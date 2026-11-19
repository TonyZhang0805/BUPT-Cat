'use strict';

const http = require('http');
const crypto = require('crypto');
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const { AppError, E } = require('./errors');
const { loadConfig } = require('./config');
const store = require('./store');
const { cleanQuestion } = require('./prompt');
const { runChat } = require('./agent');
const { compressSession } = require('./compress');
const { createSseWriter, createJsonWriter } = require('./sse');

const db = cloud.database();
const PORT = 9000;
const MAX_BODY_BYTES = 1024 * 1024;
const API_TIMEOUT_MS = 15000;
let lastCleanupAt = 0;

function log(level, data) {
  try {
    console.log(`[ai-http] ${level}`, JSON.stringify(data));
  } catch (e) {
    /* ignore */
  }
}

function json(res, status, data) {
  // 小程序 wx.cloud.callHTTPFunction 在非 2xx 时只给 fail(errMsg)，拿不到响应体；
  // 因此业务错误统一走 HTTP 200 + {ok:false,code,msgKey}，客户端按 code 渲染文案。
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new AppError('VALIDATION', 'err.validation', 413, 'body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (e) {
        reject(new AppError('VALIDATION', 'err.validation', 400, 'bad json'));
      }
    });
    req.on('error', reject);
  });
}

function bearer(req) {
  const header = req.headers.authorization || req.headers.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(String(header));
  return match ? match[1].trim() : '';
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, `${label} timeout`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

function makeApiClient(token) {
  return async function callApi(action, payload, opts) {
    const data = { action };
    if (payload !== undefined) data.payload = payload;
    if (opts && opts.token) data.token = token;
    let res;
    try {
      res = await withTimeout(cloud.callFunction({ name: 'api', data }), API_TIMEOUT_MS, `api.${action}`);
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, `api.${action} failed`);
    }
    const result = (res && res.result) || {};
    if (result.ok) return result.data;
    if (result.code === 'UNAUTHORIZED') throw E.unauthorized();
    if (result.code === 'NOT_FOUND') throw E.notFound();
    if (result.code === 'VALIDATION') throw E.validation(result.msgKey);
    throw new AppError(result.code || 'INTERNAL', result.msgKey || 'err.INTERNAL', 500);
  };
}

async function authenticate(req) {
  const token = bearer(req);
  if (!token) throw E.unauthorized();
  const data = await makeApiClient(token)('getMe', undefined, { token: true });
  if (!data || !data.user) throw E.unauthorized();
  return { token, user: data.user };
}

function sessionView(session) {
  return {
    _id: session._id,
    title: session.title || '',
    summary: session.summary || '',
    summaryVersion: session.summaryVersion || 0,
    summaryTokens: session.summaryTokens || 0,
    messageCount: session.messageCount || 0,
    generating: !!session.generating,
    generatingAt: session.generatingAt || 0,
    draftAt: session.draftAt || 0,
    draftActive: !!session.draftActive,
    archivedCount: session.archivedCount || 0,
    lastPreview: session.lastPreview || '',
    createdAt: session.createdAt || 0,
    updatedAt: session.updatedAt || 0,
  };
}

function messageView(m) {
  return {
    _id: m._id,
    role: m.role,
    content: m.content,
    status: m.status,
    refs: m.refs || [],
    sources: m.sources || [],
    archived: !!m.archived,
    seq: m.seq,
    createdAt: m.createdAt,
  };
}

async function handleSessions(req, res, ctx, method) {
  if (method === 'GET') {
    const sessions = await store.listSessions(db, ctx.user._id, ctx.config.sessions.maxPerUser);
    return json(res, 200, { ok: true, sessions: sessions.map(sessionView) });
  }
  if (method === 'POST') {
    const existing = await store.listSessions(db, ctx.user._id, ctx.config.sessions.maxPerUser);
    if (existing.length >= ctx.config.sessions.maxPerUser) {
      throw new AppError('CONFLICT', 'err.ai.sessionLimit', 409);
    }
    const session = await store.createSession(db, ctx.user._id, '新对话');
    return json(res, 200, { ok: true, session: sessionView(session) });
  }
  throw E.notFound();
}

async function handleMessages(res, ctx, sessionId) {
  if (await store.isTombstoned(db, ctx.user._id)) throw E.notFound();
  const session = await store.getSession(db, ctx.user._id, sessionId);
  const messages = await store.getMessages(db, sessionId, ctx.config.sessions.maxMessagesPerSession);
  return json(res, 200, {
    ok: true,
    session: sessionView(session),
    messages: messages.map(messageView),
  });
}

function setupStream(req, res, ctx, requestId, payload) {
  const writer = createSseWriter(res);
  // 客户端提前断开后继续生成，写入已关闭的 socket 可能触发 error；吞掉即可。
  res.on('error', () => {});
  let heartbeatTick = 0;
  const heartbeat = setInterval(() => {
    writer.ping();
    heartbeatTick += 1;
    // 长回答时续租，避免 maxActiveStreamsPerUser 租约在 60s 边界被误抢占。
    if (heartbeatTick % 2 === 0) {
      store.renewLease(db, ctx.user._id, Date.now(), 60).catch(() => {});
    }
  }, 10000);
  let finished = false;
  // 退出聊天页/连接断开不自动停止：生成继续跑完，用户回来通过 generating 状态轮询结果。
  // 只有用户明确点「停止」或调用 stop 接口才 markStop。
  return {
    writer,
    done() {
      finished = true;
      clearInterval(heartbeat);
      writer.end();
    },
  };
}

async function handleChat(req, res, ctx, body, url) {
  const retryOf =
    typeof body.retryOf === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.retryOf) ? body.retryOf : '';
  let question = cleanQuestion(body.question, ctx.config.agent.questionMaxLen);
  if (!retryOf && !question) throw E.validation('empty question');
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  if (!sessionId) throw E.validation('missing sessionId');
  if (await store.isTombstoned(db, ctx.user._id)) throw E.notFound();
  const session = await store.getSession(db, ctx.user._id, sessionId);
  const unarchived = (session.messageCount || 0) - (session.archivedCount || 0);
  if (unarchived >= ctx.config.sessions.maxMessagesPerSession) {
    throw new AppError('CONFLICT', 'err.ai.sessionFull', 409);
  }
  const requestId =
    typeof body.requestId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.requestId)
      ? body.requestId
      : crypto.randomUUID();
  const lang = body.lang === 'en' ? 'en' : 'zh';

  let leaseHeld = false;
  let userMessage = null;
  let userSeq = 0;
  let title = '';
  let isRetry = false;
  let quota = null;
  try {
    // 先占租约再扣配额：租约失败不能先吃掉一次额度。
    const leased = await store.acquireLease(
      db,
      ctx.user._id,
      Date.now(),
      60,
      ctx.config.limits.maxActiveStreamsPerUser
    );
    if (!leased) throw E.busy();
    leaseHeld = true;
    try {
      quota = await store.consumeQuota({ db, userId: ctx.user._id, limits: ctx.config.limits });
    } catch (e) {
      await store.releaseLease(db, ctx.user._id).catch(() => {});
      leaseHeld = false;
      throw e;
    }

    if (retryOf) {
      // 重试：复用原 user 消息，不重复插入；删掉它之后的旧 assistant，再重新生成。
      const existingRes = await db.collection('ai_messages').doc(retryOf).get().catch(() => null);
      const existing = existingRes && existingRes.data;
      if (
        !existing ||
        existing.userId !== ctx.user._id ||
        existing.sessionId !== sessionId ||
        existing.role !== 'user'
      ) {
        throw E.notFound();
      }
      const latestRes = await db
        .collection('ai_messages')
        .where({ sessionId, userId: ctx.user._id, role: 'user' })
        .orderBy('seq', 'desc')
        .limit(1)
        .get();
      const latest = (latestRes && latestRes.data && latestRes.data[0]) || null;
      if (!latest || latest._id !== retryOf) throw E.conflict('retry only latest user message');
      question = cleanQuestion(existing.content, ctx.config.agent.questionMaxLen);
      if (!question) throw E.validation('empty question');
      userMessage = existing;
      userSeq = existing.seq || session.messageCount || 1;
      title = session.title || '新对话';
      isRetry = true;
      const cmd = db.command || {};
      const gt = cmd.gt ? cmd.gt(userSeq) : userSeq + 1;
      await db.collection('ai_messages').where({ sessionId, seq: gt }).remove();
      // 停止接口按 requestId 校验归属；重试使用新 requestId，需要更新原位用户消息。
      await db.collection('ai_messages').doc(retryOf).update({ data: { requestId } });
      await store.updateSession(db, sessionId, {
        messageCount: userSeq,
        lastPreview: String(question).slice(0, 60),
        updatedAt: Date.now(),
        generating: true,
        generatingAt: Date.now(),
      });
      session.messageCount = userSeq;
      session.title = title;
    } else {
      userSeq = (session.messageCount || 0) + 1;
      title = (session.messageCount || 0) === 0 ? question.slice(0, 20) : session.title || '新对话';
      userMessage = store.messageDoc({
        sessionId,
        userId: ctx.user._id,
        role: 'user',
        content: question,
        status: 'ok',
        requestId,
        seq: userSeq,
        now: Date.now(),
      });
      if (await store.isTombstoned(db, ctx.user._id)) throw E.notFound();
      userMessage = await store.appendMessage(db, userMessage);
      if (await store.isTombstoned(db, ctx.user._id)) {
        await db.collection('ai_messages').doc(userMessage._id).remove().catch(() => {});
        throw E.notFound();
      }
      await store.updateSession(db, sessionId, {
        messageCount: userSeq,
        title,
        lastPreview: question.slice(0, 60),
        updatedAt: Date.now(),
        generating: true,
        generatingAt: Date.now(),
      });
      session.messageCount = userSeq;
      session.title = title;
    }
  } catch (e) {
    if (quota) {
      await store.refundQuota(db, quota).catch(() => {});
      quota = null;
    }
    if (leaseHeld) await store.releaseLease(db, ctx.user._id).catch(() => {});
    if (e instanceof AppError) throw e;
    throw new AppError('INTERNAL', 'err.INTERNAL', 500, 'save user message failed');
  }

  const callApi = makeApiClient(ctx.token);
  // 客户端 SSE 是唯一正常路径；JSON 仅供 ?json=1 的显式降级/兼容客户端。
  const jsonMode = url.searchParams.get('json') === '1';
  const deadline = Date.now() + ctx.config.agent.deadlineMs;
  const writer = jsonMode ? createJsonWriter() : null;
  let sse = null;
  if (!jsonMode) {
    sse = setupStream(req, res, ctx, requestId, {});
  }
  const out = writer || sse.writer;

  // 提前写心跳/响应头，避免网关等待首字节超时
  if (!jsonMode) out.send('status', { phase: 'start', userMessageId: userMessage && userMessage._id, retry: isRetry });

  let result;
  try {
    result = await runChat({
      db,
      config: ctx.config,
      user: ctx.user,
      session,
      messages: await store.getMessages(db, sessionId, ctx.config.sessions.maxMessagesPerSession),
      question,
      lang,
      requestId,
      noCache: isRetry,
      writer: out,
      deadline,
      deps: {
        callApi,
        llm: require('./llm'),
        search: require('./search'),
        now: () => Date.now(),
        isStopped: (id) => store.isStopped(db, id),
      },
    });
  } catch (e) {
    const err = e instanceof AppError ? e : new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, e && e.message);
    log('chat_failed', { requestId, code: err.code });
    if (!jsonMode && sse) out.send('error', { code: err.code, msgKey: err.msgKey });
    result = { error: err };
  } finally {
    // 模型/网络故障且没有产出任何正文时退还本次配额；有正文（含用户停止）
    // 说明这次生成已经真实发生，不退还。
    if (quota && result && result.error && !String(result.content || '').trim()) {
      await store.refundQuota(db, quota).catch(() => {});
      quota = null;
    }
    await store.updateSession(db, sessionId, { generating: false, generatingAt: 0 }).catch(() => {});
    await store.releaseLease(db, ctx.user._id).catch(() => {});
    if (sse) sse.done();
  }
  if (jsonMode) {
    if (!res.headersSent) {
      return json(res, result && result.error ? result.error.httpStatus || 503 : 200, {
        ok: !(result && result.error),
        code: result && result.error ? result.error.code : undefined,
        msgKey: result && result.error ? result.error.msgKey : undefined,
        content: (result && result.content) || '',
        refs: (result && result.refs) || [],
        sources: (result && result.sources) || [],
        usage: (result && result.usage) || null,
        cached: !!(result && result.cached),
        toolTrace: (result && result.toolTrace) || [],
        requestId,
      });
    }
    return undefined;
  }
  return undefined;
}

async function handleCompress(res, ctx, body) {
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  if (await store.isTombstoned(db, ctx.user._id)) throw E.notFound();
  const session = await store.getSession(db, ctx.user._id, sessionId);
  const messages = await store.getMessages(db, sessionId, ctx.config.sessions.maxMessagesPerSession);
  const active = messages.filter((m) => !m.archived);
  // 消息不足时压缩本来就是 no-op：不要先占租约/扣配额，否则用户点一次白掉一次额度。
  if (active.length <= ctx.config.agent.keepRecentMessages) {
    return json(res, 200, {
      ok: true,
      result: {
        compressed: 0,
        summary: session.summary || '',
        summaryVersion: session.summaryVersion || 0,
        tokens: session.summaryTokens || 0,
      },
    });
  }
  // 压缩同样调用模型，必须占用租约并计入配额/预算；否则可绕过日限额反复烧 token。
  const leased = await store.acquireLease(
    db,
    ctx.user._id,
    Date.now(),
    60,
    ctx.config.limits.maxActiveStreamsPerUser
  );
  if (!leased) throw E.busy();
  let quota = null;
  try {
    quota = await store.consumeQuota({ db, userId: ctx.user._id, limits: ctx.config.limits });
    const result = await compressSession({
      db,
      config: ctx.config,
      session,
      messages,
      keepRecent: ctx.config.agent.keepRecentMessages,
      expectedVersion: body.expectedVersion,
      now: Date.now(),
    });
    // 没有实际压缩（例如版本冲突前已无可压缩内容）也退还本次额度。
    if (!result || !result.compressed) {
      await store.refundQuota(db, quota).catch(() => {});
      quota = null;
    }
    return json(res, 200, { ok: true, result });
  } catch (e) {
    if (quota) {
      await store.refundQuota(db, quota).catch(() => {});
      quota = null;
    }
    throw e;
  } finally {
    await store.releaseLease(db, ctx.user._id).catch(() => {});
  }
}

function wantsSse(req, url) {
  if (!url || url.pathname !== '/api/ai/chat') return false;
  if (url.searchParams.get('json') === '1') return false;
  const accept = String((req && req.headers && req.headers.accept) || '');
  return accept.indexOf('text/event-stream') >= 0;
}

async function route(req, res) {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  const method = req.method || 'GET';
  let requestId = null;
  if (Date.now() - lastCleanupAt > 5 * 60 * 1000) {
    lastCleanupAt = Date.now();
    store.cleanupExpired(db).catch(() => {});
  }
  try {
    if (url.pathname === '/health') {
      return json(res, 200, { ok: true, node: process.version, time: Date.now() });
    }
    const ctx = { config: null, token: '', user: null };
    ctx.config = await loadConfig(db);
    const authed = await authenticate(req);
    ctx.token = authed.token;
    ctx.user = authed.user;

    if (url.pathname === '/api/ai/sessions' && (method === 'GET' || method === 'POST')) {
      return await handleSessions(req, res, ctx, method);
    }
    let m = /^\/api\/ai\/sessions\/([^/]+)\/messages$/.exec(url.pathname);
    if (m && method === 'GET') {
      return await handleMessages(res, ctx, decodeURIComponent(m[1]));
    }
    m = /^\/api\/ai\/sessions\/([^/]+)\/summary$/.exec(url.pathname);
    if (m && method === 'DELETE') {
      return json(res, 200, { ok: true, result: await store.clearSummary(db, ctx.user._id, decodeURIComponent(m[1])) });
    }
    m = /^\/api\/ai\/sessions\/([^/]+)\/draft$/.exec(url.pathname);
    if (m && method === 'POST') {
      const body = await readBody(req);
      const result = await store.setDraftActive(
        db,
        ctx.user._id,
        decodeURIComponent(m[1]),
        body.active === true
      );
      return json(res, 200, { ok: true, result });
    }
    m = /^\/api\/ai\/sessions\/([^/]+)$/.exec(url.pathname);
    if (m && method === 'DELETE') {
      const emptyOnly = url.searchParams.get('emptyOnly') === '1';
      const result = await store.deleteSession(db, ctx.user._id, decodeURIComponent(m[1]), { emptyOnly });
      return json(res, 200, { ok: true, result });
    }
    m = /^\/api\/ai\/chat\/([^/]+)\/stop$/.exec(url.pathname);
    if (m && method === 'POST') {
      const body = await readBody(req);
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
      if (!sessionId) throw E.validation('missing sessionId');
      await store.getSession(db, ctx.user._id, sessionId);
      const rid = decodeURIComponent(m[1]);
      const owned = await db
        .collection('ai_messages')
        .where({ requestId: rid, userId: ctx.user._id, sessionId })
        .limit(1)
        .get();
      if (!owned || !(owned.data || []).length) throw E.notFound();
      await store.markStop(db, rid);
      return json(res, 200, { ok: true, stopped: true });
    }
    if (url.pathname === '/api/ai/chat' && method === 'POST') {
      const body = await readBody(req);
      requestId = body.requestId || null;
      return await handleChat(req, res, ctx, body, url);
    }
    if (url.pathname === '/api/ai/compress' && method === 'POST') {
      return await handleCompress(res, ctx, await readBody(req));
    }
    throw E.notFound();
  } catch (e) {
    const err = e instanceof AppError ? e : new AppError('INTERNAL', 'err.INTERNAL', 500, e && e.message);
    log('error', {
      requestId,
      route: url.pathname,
      code: err.code,
      status: err.httpStatus,
      ms: Date.now() - started,
    });
    if (res.headersSent) {
      try {
        res.write(`event: error\ndata: ${JSON.stringify({ code: err.code, msgKey: err.msgKey })}\n\n`);
      } catch (e2) {
        /* ignore */
      }
      try {
        res.end();
      } catch (e2) {
        /* ignore */
      }
      return undefined;
    }
    if (wantsSse(req, url)) {
      // 预流式错误（401/限流/额度/会话满等）也要以 SSE 帧返回；
      // enableChunked 的 success.data 为空，客户端只能从流里拿到业务错误。
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.end(`event: error\ndata: ${JSON.stringify({ code: err.code, msgKey: err.msgKey })}\n\n`);
      return undefined;
    }
    return json(res, err.httpStatus || 500, { ok: false, code: err.code, msgKey: err.msgKey });
  } finally {
    log('access', {
      requestId,
      route: url.pathname,
      method,
      ms: Date.now() - started,
    });
  }
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    if (!res.headersSent) json(res, 500, { ok: false, code: 'INTERNAL', msgKey: 'err.INTERNAL' });
    else {
      try {
        res.end();
      } catch (e2) {
        /* ignore */
      }
    }
  });
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 70000;
server.requestTimeout = 90000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ai-http] listening on ${PORT}, node ${process.version}`);
});

module.exports = { server, route };
