'use strict';

const { AppError } = require('./errors');

const PROMPT_VERSION = 'ai-chat-v1';

const DEFAULT_CONFIG = {
  _id: 'main',
  version: 1,
  transport: 'sse',
  promptVersion: PROMPT_VERSION,
  providers: [
    {
      id: 'primary',
      type: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: '',
      supportsTools: true,
      supportsStreaming: true,
      thinking: 'disabled',
      timeoutMs: 30000,
      maxOutputTokens: 1200,
      temperature: 0.3,
    },
  ],
  search: {
    enabled: true,
    provider: 'zhipu',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKey: '',
    engine: 'search_std',
    maxResults: 5,
    timeoutMs: 8000,
  },
  agent: {
    maxSteps: 3,
    maxToolCallsPerStep: 3,
    maxOutputChars: 1200,
    questionMaxLen: 300,
    historyMaxMessages: 12,
    contextWindowTokens: 32000,
    requestBudgetTokens: 28000,
    compressTriggerRatio: 0.6,
    compressHardRatio: 0.8,
    keepRecentMessages: 6,
    summaryMaxTokens: 600,
    deadlineMs: 52000,
  },
  limits: {
    userPerMinute: 5,
    userPerDay: 300,
    globalPerDay: 1000,
    dailyBudgetCny: 10,
    maxActiveStreamsPerUser: 1,
  },
  pricing: { inputCnyPerMTokens: 2, outputCnyPerMTokens: 8 },
  sessions: { maxPerUser: 50, maxMessagesPerSession: 200 },
  cache: { enabled: true, ttlSec: 3600 },
};

function isHttps(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url);
}

function num(value, fallback, min, max) {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  if (min !== undefined && n < min) return min;
  if (max !== undefined && n > max) return max;
  return n;
}

function normalizeProvider(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const baseUrl = String(raw.baseUrl || '').trim().replace(/\/+$/, '');
  const model = String(raw.model || '').trim();
  const apiKey = String(raw.apiKey || '').trim();
  if (raw.type && raw.type !== 'openai-compatible') return null;
  if (!isHttps(baseUrl) || !model || !apiKey) return null;
  return {
    id: String(raw.id || `provider-${index}`),
    type: 'openai-compatible',
    baseUrl,
    model,
    apiKey,
    supportsTools: raw.supportsTools !== false,
    supportsStreaming: raw.supportsStreaming !== false,
    thinking: raw.thinking === 'enabled' ? 'enabled' : 'disabled',
    timeoutMs: num(raw.timeoutMs, 30000, 3000, 60000),
    maxOutputTokens: num(raw.maxOutputTokens, 1200, 64, 4096),
    temperature: num(raw.temperature, 0.3, 0, 1.5),
  };
}

function normalizeSearch(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const provider = ['zhipu', 'bocha', 'tavily', 'none'].indexOf(src.provider) >= 0 ? src.provider : 'none';
  const out = {
    enabled: src.enabled !== false,
    provider,
    baseUrl: String(src.baseUrl || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/+$/, ''),
    apiKey: String(src.apiKey || '').trim(),
    engine: String(src.engine || 'search_std'),
    maxResults: num(src.maxResults, 5, 1, 10),
    timeoutMs: num(src.timeoutMs, 8000, 1000, 20000),
  };
  // 搜索不是核心路径：缺 key/非法配置只禁用联网，不 fail-closed。
  if (out.provider !== 'none' && (!out.apiKey || !isHttps(out.baseUrl))) {
    out.enabled = false;
    out.provider = 'none';
  }
  if (out.provider === 'none') out.enabled = false;
  return out;
}

function normalizeConfig(doc) {
  if (!doc || typeof doc !== 'object') {
    throw new AppError('AI_NOT_CONFIGURED', 'err.AI_NOT_CONFIGURED', 503, 'ai_config missing');
  }
  const providers = (Array.isArray(doc.providers) ? doc.providers : [])
    .map(normalizeProvider)
    .filter(Boolean);
  if (!providers.length) {
    throw new AppError('AI_NOT_CONFIGURED', 'err.AI_NOT_CONFIGURED', 503, 'no valid provider');
  }
  const agentRaw = doc.agent && typeof doc.agent === 'object' ? doc.agent : {};
  const limitsRaw = doc.limits && typeof doc.limits === 'object' ? doc.limits : {};
  const sessionsRaw = doc.sessions && typeof doc.sessions === 'object' ? doc.sessions : {};
  const cacheRaw = doc.cache && typeof doc.cache === 'object' ? doc.cache : {};
  const pricingRaw = doc.pricing && typeof doc.pricing === 'object' ? doc.pricing : {};
  return {
    _id: doc._id || 'main',
    version: num(doc.version, 1, 1),
    transport: doc.transport === 'json' ? 'json' : 'sse',
    promptVersion: String(doc.promptVersion || PROMPT_VERSION),
    providers,
    search: normalizeSearch(doc.search),
    agent: {
      maxSteps: num(agentRaw.maxSteps, 3, 1, 5),
      maxToolCallsPerStep: num(agentRaw.maxToolCallsPerStep, 3, 1, 5),
      maxOutputChars: num(agentRaw.maxOutputChars, 1200, 200, 4000),
      questionMaxLen: num(agentRaw.questionMaxLen, 300, 20, 1000),
      historyMaxMessages: num(agentRaw.historyMaxMessages, 12, 2, 40),
      contextWindowTokens: num(agentRaw.contextWindowTokens, 32000, 4000, 1000000),
      requestBudgetTokens: num(agentRaw.requestBudgetTokens, 28000, 2000, 1000000),
      compressTriggerRatio: num(agentRaw.compressTriggerRatio, 0.6, 0.2, 0.95),
      compressHardRatio: num(agentRaw.compressHardRatio, 0.8, 0.3, 0.99),
      keepRecentMessages: num(agentRaw.keepRecentMessages, 6, 2, 20),
      summaryMaxTokens: num(agentRaw.summaryMaxTokens, 600, 100, 2000),
      deadlineMs: num(agentRaw.deadlineMs, 52000, 5000, 120000),
    },
    limits: {
      userPerMinute: num(limitsRaw.userPerMinute, 5, 1, 1000),
      userPerDay: num(limitsRaw.userPerDay, 300, 1, 10000),
      globalPerDay: num(limitsRaw.globalPerDay, 1000, 1, 100000),
      dailyBudgetCny: num(limitsRaw.dailyBudgetCny, 10, 0, 10000),
      maxActiveStreamsPerUser: num(limitsRaw.maxActiveStreamsPerUser, 1, 1, 5),
    },
    pricing: {
      inputCnyPerMTokens: num(pricingRaw.inputCnyPerMTokens, 2, 0, 1000),
      outputCnyPerMTokens: num(pricingRaw.outputCnyPerMTokens, 8, 0, 1000),
    },
    sessions: {
      maxPerUser: num(sessionsRaw.maxPerUser, 50, 1, 5000),
      maxMessagesPerSession: num(sessionsRaw.maxMessagesPerSession, 200, 20, 1000),
    },
    cache: {
      enabled: cacheRaw.enabled !== false,
      ttlSec: num(cacheRaw.ttlSec, 3600, 60, 86400),
    },
  };
}

async function loadConfig(db) {
  let doc = null;
  try {
    const res = await db.collection('ai_config').doc('main').get();
    doc = res && res.data;
  } catch (e) {
    throw new AppError('AI_NOT_CONFIGURED', 'err.AI_NOT_CONFIGURED', 503, 'ai_config unreadable');
  }
  return normalizeConfig(doc);
}

module.exports = {
  DEFAULT_CONFIG,
  PROMPT_VERSION,
  normalizeConfig,
  loadConfig,
  isHttps,
};
