'use strict';

const crypto = require('crypto');
const { AppError } = require('./errors');
const { buildMessages } = require('./prompt');
const { buildCatalog, projectCatList, projectStats } = require('./data');
const { createToolbox, CAMPUS_TABS } = require('./tools');
const { createStreamGuard, extractRefs, validSources } = require('./guard');
const { compressSession, estimateMessages, estimateTokens } = require('./compress');
const store = require('./store');

class StopError extends Error {
  constructor() {
    super('stopped');
    this.name = 'StopError';
  }
}

const TOOL_LABELS = {
  listCats: { zh: '正在查看猫咪列表', en: 'Checking cat lists' },
  getCat: { zh: '正在查看猫档案', en: 'Checking a cat profile' },
  getComments: { zh: '正在查看评论', en: 'Checking comments' },
  getStats: { zh: '正在查看数据看板', en: 'Checking dashboard stats' },
  getMyFavorites: { zh: '正在查看我的收藏', en: 'Checking your favorites' },
  getMyLikes: { zh: '正在查看我的点赞', en: 'Checking your likes' },
  getBreedCatalog: { zh: '正在查看品种目录', en: 'Checking breed catalog' },
  webSearch: { zh: '正在联网搜索', en: 'Searching the web' },
};

function toolLabel(name, lang) {
  const item = TOOL_LABELS[name];
  if (!item) return lang === 'en' ? 'Working' : '处理中';
  return lang === 'en' ? item.en : item.zh;
}

function toolArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function safeJson(value, max) {
  const text = JSON.stringify(value);
  return text.length > (max || 20000) ? `${text.slice(0, max || 20000)}…` : text;
}

function catalogVersion(catalog) {
  const ids = (catalog.cats || []).map((c) => `${c.id}:${c.name}:${c.likeTotal}:${c.favoriteTotal}`);
  return crypto.createHash('sha1').update(ids.join('|')).digest('hex').slice(0, 12);
}

async function loadCatalog(callApi) {
  // 四个取数互不依赖：并行请求，降低首字前延迟（getAiSnapshot 只用来补 relations）。
  const results = await Promise.all([
    callApi('listCats', { tab: 'xitucheng', sort: 'likes' }).catch(() => null),
    callApi('listCats', { tab: 'shahe', sort: 'likes' }).catch(() => null),
    callApi('getStats', { campus: 'all' }).catch(() => null),
    callApi('getAiSnapshot').catch(() => null),
  ]);
  const catsByTab = {
    xitucheng: projectCatList((results[0] && results[0].cats) || []),
    shahe: projectCatList((results[1] && results[1].cats) || []),
  };
  const stats = projectStats(results[2]);
  const snapshot = results[3];
  try {
    const relMap = new Map();
    for (const row of (snapshot && snapshot.cats) || []) {
      if (row && row.id) relMap.set(row.id, row.relations || []);
    }
    for (const tab of Object.keys(catsByTab)) {
      for (const cat of catsByTab[tab]) {
        const rels = relMap.get(cat.id);
        if (rels && rels.length) cat.relations = rels;
      }
    }
  } catch (e) {
    // 关系摘要失败不阻塞：工具 getCat 仍可查单只猫关系
  }
  const catalog = buildCatalog(catsByTab, stats);
  catalog.version = catalogVersion(catalog);
  return catalog;
}

function usageCost(usage, config) {
  const inTok = (usage && usage.in) || 0;
  const outTok = (usage && usage.out) || 0;
  const p = config.pricing || {};
  return (inTok * (p.inputCnyPerMTokens || 0) + outTok * (p.outputCnyPerMTokens || 0)) / 1000000;
}

function addUsage(total, usage) {
  if (!usage) return total;
  return {
    in: (total.in || 0) + (usage.in || 0),
    out: (total.out || 0) + (usage.out || 0),
    cached: (total.cached || 0) + (usage.cached || 0),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runChat({ db, config, user, session, messages, question, lang, requestId, writer, deadline, deps, noCache }) {
  const now = deps.now || (() => Date.now());
  const callApi = deps.callApi;
  const llm = deps.llm;
  const search = deps.search;
  const controller = new AbortController();
  let stopDetected = false;
  let stopTimer = null;

  function startStopWatch() {
    let last = 0;
    stopTimer = setInterval(async () => {
      if (stopDetected) return;
      if (Date.now() - last < 500) return;
      last = Date.now();
      try {
        if (await deps.isStopped(requestId)) {
          stopDetected = true;
          controller.abort();
        }
      } catch (e) {
        /* 停止检测失败不阻断回答 */
      }
    }, 250);
    if (stopTimer.unref) stopTimer.unref();
  }

  function stopWatch() {
    if (stopTimer) clearInterval(stopTimer);
    stopTimer = null;
  }

  const usageTotal = { in: 0, out: 0, cached: 0 };
  const guard = createStreamGuard({ maxChars: config.agent.maxOutputChars });
  const toolbox = createToolbox({
    callApi,
    config,
    search,
    signal: controller.signal,
    log: (row) => console.log('[ai-http] tool', JSON.stringify(row)),
  });
  const history = messages.filter((m) => !(m.role === 'user' && m.content === question));
  let summary = session.summary || '';
  let activeHistory = history.filter((m) => !m.archived);

  let assistantSeq = (session.messageCount || 0) + 1;
  let finalStatus = 'ok';
  let finalFinish = 'stop';

  async function saveAssistant(content, status, extra) {
    // 注销 tombstone：不写 assistant 消息；返回 null 让调用方仍能结束 SSE。
    if (await store.isTombstoned(db, user._id)) return { _id: null };
    const msg = store.messageDoc({
      sessionId: session._id,
      userId: user._id,
      role: 'assistant',
      content,
      status,
      refs: (extra && extra.refs) || [],
      sources: (extra && extra.sources) || [],
      model: config.providers[0].model,
      promptVersion: config.promptVersion,
      tokensIn: usageTotal.in,
      tokensOut: usageTotal.out,
      seq: assistantSeq,
      now: now(),
    });
    if (await store.isTombstoned(db, user._id)) return { _id: null };
    const saved = await store.appendMessage(db, msg);
    if (await store.isTombstoned(db, user._id)) {
      // 写入期间被注销：删除刚写的 assistant，避免孤儿数据。
      await db.collection('ai_messages').doc(saved._id).remove().catch(() => {});
      return { _id: null };
    }
    await store.updateSession(db, session._id, {
      messageCount: assistantSeq,
      lastPreview: String(content || '').slice(0, 60),
      updatedAt: now(),
    });
    if (await store.isTombstoned(db, user._id)) {
      await db.collection('ai_messages').doc(saved._id).remove().catch(() => {});
      return { _id: null };
    }
    return saved;
  }

  try {
    startStopWatch();
    // 1) catalog + 自动压缩
    const catalog = await loadCatalog(callApi);
    toolbox.rememberCats(catalog.cats);
    const approxTokens =
      estimateMessages(activeHistory) +
      estimateTokens(JSON.stringify(catalog)) +
      estimateTokens(question) +
      estimateTokens(summary);
    const trigger = config.agent.contextWindowTokens * config.agent.compressTriggerRatio;
    let compressed = 0;
    if (activeHistory.length > config.agent.keepRecentMessages && approxTokens > trigger) {
      writer.send('status', { phase: 'compress', text: lang === 'en' ? 'Organizing context' : '正在整理上下文' });
      try {
        const result = await compressSession({
          db,
          config,
          session,
          messages: activeHistory,
          keepRecent: config.agent.keepRecentMessages,
          now: now(),
        });
        compressed = result.compressed || 0;
        summary = result.summary || summary;
        const keep = config.agent.keepRecentMessages;
        activeHistory = activeHistory.slice(-keep);
      } catch (e) {
        console.error('[ai-http] compress failed, fallback to sliding window', e && e.code);
        activeHistory = activeHistory.slice(-config.agent.keepRecentMessages);
      }
    }
    // 硬截断：压缩后仍超 80% 时只保留最近几轮
    const hardTokens = config.agent.contextWindowTokens * config.agent.compressHardRatio;
    if (estimateMessages(activeHistory) + estimateTokens(JSON.stringify(catalog)) > hardTokens) {
      activeHistory = activeHistory.slice(-config.agent.keepRecentMessages);
    }

    // 2) 缓存：只对「无历史、无摘要」的首轮问题启用，避免多轮指代被旧答案污染。
    const promptVersion = config.promptVersion;
    const provider = config.providers[0];
    // 个人数据问题不走答案缓存：收藏/点赞变化后必须重新取数。
    const personalQuestion = /我的|我.{0,4}(收藏|点赞)|my\s+(favorites?|likes?)/i.test(question);
    const cacheEligible =
      config.cache.enabled &&
      !noCache &&
      !personalQuestion &&
      activeHistory.length === 0 &&
      !summary &&
      !toolbox.searchUsed &&
      compressed === 0;
    const key = store.cacheKey([
      question,
      lang,
      catalog.version,
      provider.model,
      promptVersion,
      user._id,
    ]);
    if (cacheEligible) {
      try {
        const cached = await store.getCache(db, key, now());
        if (cached && cached.content) {
          for (let i = 0; i < cached.content.length; i += 60) {
            if (stopDetected) throw new StopError();
            writer.send('delta', { text: cached.content.slice(i, i + 60) });
          }
          const refs = cached.refs || [];
          const sources = cached.sources || [];
          if (refs.length) writer.send('refs', { cats: refs });
          if (sources.length) writer.send('sources', { items: sources });
          const saved = await saveAssistant(cached.content, 'ok', { refs, sources });
          writer.send('done', {
            messageId: saved._id,
            usage: { in: 0, out: 0 },
            cached: true,
            finish: 'stop',
            toolTrace: [],
          });
          return { content: cached.content, refs, sources, cached: true, usage: usageTotal };
        }
      } catch (e) {
        if (e instanceof StopError) throw e;
        console.error('[ai-http] cache read failed', e && e.code);
      }
    }

    // 3) Agent loop
    let llmMessages = buildMessages({
      lang,
      summary,
      history: activeHistory,
      catalog,
      question,
      agent: config.agent,
    });
    let content = '';
    let step = 0;
    let thinkingSent = false;
    let toolCallCount = 0;
    while (step < config.agent.maxSteps) {
      if (stopDetected) throw new StopError();
      if (now() > deadline) break;
      if (!thinkingSent) {
        writer.send('status', { phase: 'thinking', text: lang === 'en' ? 'Thinking' : '思考中' });
        thinkingSent = true;
      }
      // 工具结果可能把上下文撑大：每次模型调用前做一次硬预算检查，避免 provider 超限后才失败。
      if (estimateMessages(llmMessages) > config.agent.requestBudgetTokens) {
        throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'request token budget exceeded');
      }
      let emittedThisStep = false;
      let result;
      let lastErr = null;
      for (const candidate of config.providers) {
        try {
          result = await llm.streamChat({
            provider: candidate,
            messages: llmMessages,
            tools: toolbox.definitions,
            timeoutMs: Math.min(candidate.timeoutMs, Math.max(5000, deadline - now())),
            signal: controller.signal,
            onReasoning: () => {},
            onDelta: (text) => {
              if (stopDetected) return;
              const safe = guard.push(text);
              if (safe) {
                emittedThisStep = true;
                writer.send('delta', { text: safe });
              }
            },
          });
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          if (emittedThisStep) throw e;
          console.error('[ai-http] provider failed', candidate.id, e && e.code);
        }
      }
      if (lastErr) throw lastErr;
      usageTotal.in += (result.usage && result.usage.in) || 0;
      usageTotal.out += (result.usage && result.usage.out) || 0;
      usageTotal.cached += (result.usage && result.usage.cached) || 0;

      if (result.toolCalls && result.toolCalls.length) {
        // 少数模型会在同一轮既输出正文又请求工具：正文优先，按终答处理，避免重复输出。
        if (String(result.content || '').trim()) {
          content = result.content;
          break;
        }
        const calls = result.toolCalls.slice(0, config.agent.maxToolCallsPerStep);
        llmMessages.push({
          role: 'assistant',
          content: null,
          tool_calls: calls.map((c) => ({
            id: c.id || `call_${toolCallCount + 1}`,
            type: 'function',
            function: { name: c.function.name, arguments: c.function.arguments || '{}' },
          })),
        });
        for (const call of calls) {
          if (stopDetected) throw new StopError();
          if (now() > deadline) break;
          toolCallCount += 1;
          const name = call.function.name;
          const args = toolArgs(call.function.arguments);
          writer.send('status', { phase: 'tool', name, text: toolLabel(name, lang) });
          const out = await toolbox.execute(name, args);
          llmMessages.push({
            role: 'tool',
            tool_call_id: call.id || `call_${toolCallCount}`,
            name,
            content: safeJson(out.ok ? out.data : { error: out.error }),
          });
        }
        step += 1;
        continue;
      }
      content = result.content || '';
      finalFinish = result.finishReason || 'stop';
      if (finalFinish === 'length') finalStatus = 'partial';
      break;
    }

    if (stopDetected) throw new StopError();
    if (!content) {
      // 达到轮次上限/预算后没有任何终答：用最后一条工具结果做兜底说明
      content =
        lang === 'en'
          ? 'I could not finish checking the data. Please try again.'
          : '这次没能完成查询，请稍后再试。';
      finalStatus = 'partial';
    }
    const finished = guard.finish(content);
    content = finished.text;
    const refs = extractRefs(content, toolbox.cats);
    const sources = validSources(toolbox.searchFailed ? [] : toolbox.sources);
    if (refs.length) writer.send('refs', { cats: refs });
    if (sources.length) writer.send('sources', { items: sources });

    const saved = await saveAssistant(content, finalStatus, { refs, sources });
    const usage = { in: usageTotal.in, out: usageTotal.out };
    const cost = usageCost(usage, config);
    try {
      await store.addCost(db, cost, now());
    } catch (e) {
      console.error('[ai-http] addCost failed', e && e.code);
    }
    if (cacheEligible && finalStatus === 'ok') {
      try {
        await store.putCache(
          db,
          key,
          {
            userId: user._id,
            sessionId: session._id,
            question,
            content,
            refs,
            sources,
            model: provider.model,
            promptVersion,
          },
          config.cache.ttlSec
        );
      } catch (e) {
        console.error('[ai-http] cache write failed', e && e.code);
      }
    }
    writer.send('done', {
      messageId: saved._id,
      usage,
      cached: false,
      finish: finalFinish,
      toolTrace: toolbox.trace,
      costCny: Math.round(cost * 10000) / 10000,
    });
    return {
      content,
      refs,
      sources,
      cached: false,
      usage: usageTotal,
      toolTrace: toolbox.trace,
      status: finalStatus,
      costCny: cost,
    };
  } catch (e) {
    stopWatch();
    if (e instanceof StopError || stopDetected) {
      const partial = guard.emitted || '';
      try {
        const saved = await saveAssistant(partial, 'stopped', {});
        writer.send('stopped', { messageId: saved._id, finish: 'stopped' });
      } catch (e2) {
        writer.send('stopped', { messageId: null, finish: 'stopped' });
      }
      return { content: partial, stopped: true, usage: usageTotal };
    }
    const err = e instanceof AppError ? e : new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, e && e.message);
    const partial = guard.emitted || '';
    try {
      await saveAssistant(partial, prefixStatus(partial, err), {});
    } catch (e2) {
      console.error('[ai-http] save partial failed', e2 && e2.code);
    }
    writer.send('error', { code: err.code, msgKey: err.msgKey });
    return { error: err, content: partial, usage: usageTotal };
  } finally {
    stopWatch();
    try {
      controller.abort();
    } catch (e) {
      /* ignore */
    }
  }
}

function prefixStatus(partial, err) {
  if (partial) return 'partial';
  return 'error';
}

module.exports = { runChat, StopError, loadCatalog, catalogVersion, usageCost, toolLabel };
