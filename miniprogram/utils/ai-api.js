// AI HTTP 云函数客户端：JSON 接口 + SSE 流式接口。
// 注意：wx.cloud.callHTTPFunction 没有 abort/task 对象，停止生成走服务端 stop 接口。
const { getToken, handleUnauthorized } = require('./api');
const { getEnv } = require('./env');
const { keyForCode } = require('./errors');
const { createSseParser } = require('./sse');

const FN_NAME = 'ai-http';
const JSON_TIMEOUT_MS = 30000;

function aiError(code, msgKey, extra) {
  const err = new Error(msgKey || keyForCode(code));
  err.code = code || 'NETWORK';
  err.msgKey = msgKey || keyForCode(err.code);
  if (extra) Object.assign(err, extra);
  return err;
}

function authHeader() {
  const token = getToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function hasHttpFunction() {
  return !!(typeof wx !== 'undefined' && wx.cloud && typeof wx.cloud.callHTTPFunction === 'function');
}

function randomRequestId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = 'r';
  for (let i = 0; i < 20; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function errorFromResponse(statusCode, data, failErr) {
  if (data && data.code) return aiError(data.code, data.msgKey);
  if (!statusCode && failErr) {
    const msg = String(failErr.errMsg || failErr.message || '');
    const match = /code:\s*(\d{3})/.exec(msg);
    if (match) statusCode = Number(match[1]);
  }
  if (statusCode === 401) return aiError('UNAUTHORIZED', 'err.UNAUTHORIZED');
  if (statusCode === 404) return aiError('NOT_FOUND', 'err.NOT_FOUND');
  if (statusCode === 429) return aiError('AI_RATE_LIMIT', 'err.ai.rateLimit');
  if (statusCode === 503) return aiError('AI_UNAVAILABLE', 'err.ai.unavailable');
  if (statusCode === 400) return aiError('VALIDATION', 'err.VALIDATION');
  if (statusCode === 409) return aiError('CONFLICT', 'err.CONFLICT');
  if (failErr) return aiError('NETWORK', 'err.network');
  return aiError('NETWORK', 'err.network');
}

// JSON 请求（非流式）。返回 data；HTTP/业务错误转 Error。
function callJson(path, method, data) {
  return new Promise((resolve, reject) => {
    if (!hasHttpFunction()) {
      reject(aiError('NETWORK', 'err.ai.unavailable'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(aiError('NETWORK', 'err.network'));
    }, JSON_TIMEOUT_MS);
    function finish(fn, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    }
    wx.cloud.callHTTPFunction({
      name: FN_NAME,
      config: { env: getEnv() },
      path,
      method: (method || 'GET').toLowerCase(),
      data: data || {},
      header: authHeader(),
      success(res) {
        const body = res && res.data;
        if (res && res.statusCode >= 200 && res.statusCode < 300 && body && body.ok !== false) {
          finish(resolve, body);
          return;
        }
        const err = errorFromResponse(res && res.statusCode, body, null);
        if (err.code === 'UNAUTHORIZED') handleUnauthorized(err);
        finish(reject, err);
      },
      fail(err) {
        finish(reject, errorFromResponse(0, null, err));
      },
    });
  });
}

function listSessions() {
  return callJson('/api/ai/sessions', 'GET').then((res) => res.sessions || []);
}

function createSession() {
  return callJson('/api/ai/sessions', 'POST', {}).then((res) => res.session);
}

function getMessages(sessionId) {
  return callJson(`/api/ai/sessions/${encodeURIComponent(sessionId)}/messages`, 'GET');
}

function deleteSession(sessionId, options) {
  const suffix = options && options.emptyOnly ? '?emptyOnly=1' : '';
  return callJson(`/api/ai/sessions/${encodeURIComponent(sessionId)}${suffix}`, 'DELETE');
}

function setDraftActive(sessionId, active) {
  return callJson(`/api/ai/sessions/${encodeURIComponent(sessionId)}/draft`, 'POST', { active: !!active });
}

function compress(sessionId, expectedVersion) {
  return callJson('/api/ai/compress', 'POST', {
    sessionId,
    expectedVersion,
  });
}

function clearSummary(sessionId) {
  return callJson(`/api/ai/sessions/${encodeURIComponent(sessionId)}/summary`, 'DELETE');
}

function stopChat(requestId, sessionId) {
  return callJson(`/api/ai/chat/${encodeURIComponent(requestId)}/stop`, 'POST', { sessionId });
}

// 流式对话。onEvent(event, data) 收到 status/delta/refs/sources/stopped/done/error。
// 返回 { requestId, stop }：stop() 只发停止标记，不保证立即断开（客户端无 abort）。
function chatStream({ sessionId, question, lang, retryOf, onEvent, onFinish }) {
  const requestId = randomRequestId();
  let finished = false;
  let watchdog = null;

  function clearWatchdog() {
    if (watchdog) clearTimeout(watchdog);
    watchdog = null;
  }

  function emit(event, data) {
    if (event === 'done' || event === 'stopped' || event === 'error') {
      finished = true;
      clearWatchdog();
    }
    if (event === 'error' && data && data.code === 'UNAUTHORIZED') {
      handleUnauthorized(aiError('UNAUTHORIZED', data.msgKey || 'err.UNAUTHORIZED'));
    }
    if (typeof onEvent === 'function') onEvent(event, data);
    if (finished && typeof onFinish === 'function') onFinish(event, data);
  }

  if (!hasHttpFunction()) {
    emit('error', { code: 'AI_UNAVAILABLE', msgKey: 'err.ai.unavailable' });
    return { requestId, stop() {} };
  }

  // 客户端兜底：callHTTPFunction 在极端情况下可能不回调，70s 后强制结束，避免 UI 永久卡在流式态。
  watchdog = setTimeout(() => {
    if (!finished) emit('error', { code: 'NETWORK', msgKey: 'err.network' });
  }, 70000);

  let rawBody = '';
  const parser = createSseParser((event, data) => emit(event, data), {
    onRaw: (text) => {
      rawBody += text;
    },
  });
  let headerStatus = 0;
  wx.cloud.callHTTPFunction({
    name: FN_NAME,
    config: { env: getEnv() },
    path: '/api/ai/chat',
    method: 'post',
    data: { sessionId, question, lang, requestId, retryOf: retryOf || undefined },
    header: Object.assign({}, authHeader(), { Accept: 'text/event-stream' }),
    enableChunked: true,
    onHeadersReceived(res) {
      if (res && res.statusCode) headerStatus = res.statusCode;
    },
    onChunkedReceived(res) {
      if (finished) return;
      parser.push(res && res.data);
    },
    success(res) {
      if (finished) return;
      parser.flush();
      if (finished) return;
      // enableChunked 时 success 的 res.data 恒为空；服务端在 SSE 建立前返回的
      // JSON 错误（401/限流/额度/会话不存在）只能从 onChunkedReceived 的原始文本恢复。
      let body = res && res.data;
      if ((!body || typeof body !== 'object') && rawBody.trim()) {
        try {
          body = JSON.parse(rawBody.trim());
        } catch (e) {
          body = null;
        }
      } else if (typeof body === 'string' && body.trim()) {
        try {
          body = JSON.parse(body);
        } catch (e) {
          /* leave string; errorFromResponse falls back */
        }
      }
      const err = errorFromResponse((res && res.statusCode) || headerStatus, body, null);
      emit('error', { code: err.code, msgKey: err.msgKey });
    },
    fail(err) {
      if (finished) return;
      const mapped = errorFromResponse(0, null, err);
      emit('error', { code: mapped.code, msgKey: mapped.msgKey });
    },
  });

  return {
    requestId,
    stop() {
      stopChat(requestId, sessionId).catch(() => {});
    },
  };
}

module.exports = {
  aiError,
  hasHttpFunction,
  callJson,
  listSessions,
  createSession,
  getMessages,
  deleteSession,
  setDraftActive,
  compress,
  clearSummary,
  stopChat,
  chatStream,
  randomRequestId,
  FN_NAME,
};
