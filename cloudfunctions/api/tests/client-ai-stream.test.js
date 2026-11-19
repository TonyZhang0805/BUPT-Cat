'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createSseParser } = require('../../../miniprogram/utils/sse');

test('SSE parser：onRaw 收集无 data: 前缀的 JSON 错误体', () => {
  let raw = '';
  const events = [];
  const parser = createSseParser((event, data) => events.push({ event, data }), {
    onRaw: (text) => {
      raw += text;
    },
  });
  const body = JSON.stringify({ ok: false, code: 'AI_RATE_LIMIT', msgKey: 'err.ai.rateLimit' });
  const bytes = Buffer.from(body, 'utf8');
  parser.push(bytes.slice(0, 10));
  parser.push(bytes.slice(10));
  parser.flush();
  assert.strictEqual(raw, body);
  assert.strictEqual(events.length, 0);
});

test('chatStream：chunked success.data 为空时仍能把预流式 JSON 错误映射为业务错误', async () => {
  const storage = { token: 'expired-token' };
  global.getApp = () => null;
  global.wx = {
    getStorageSync: (key) => storage[key] || '',
    setStorageSync: (key, value) => {
      storage[key] = value;
    },
    removeStorageSync: (key) => {
      delete storage[key];
    },
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    cloud: {
      callHTTPFunction(opts) {
        const body = JSON.stringify({ ok: false, code: 'AI_RATE_LIMIT', msgKey: 'err.ai.rateLimit' });
        opts.onChunkedReceived({ data: Buffer.from(body, 'utf8') });
        opts.success({ statusCode: 200, data: '' });
      },
    },
  };
  delete require.cache[require.resolve('../../../miniprogram/utils/ai-api')];
  const { chatStream } = require('../../../miniprogram/utils/ai-api');
  const events = [];
  await new Promise((resolve) => {
    chatStream({
      sessionId: 's1',
      question: 'q',
      lang: 'zh',
      onEvent: (event, data) => events.push({ event, data }),
      onFinish: () => resolve(),
    });
  });
  const error = events.find((item) => item.event === 'error');
  assert.ok(error, 'must emit error');
  assert.strictEqual(error.data.code, 'AI_RATE_LIMIT');
  assert.strictEqual(error.data.msgKey, 'err.ai.rateLimit');
  delete global.wx;
  delete global.getApp;
});

test('chatStream：预流式 401 清 token 并跳登录，而不是网络错误', async () => {
  const storage = { token: 'expired-token' };
  let relaunched = 0;
  global.getApp = () => null;
  global.getCurrentPages = () => [];
  global.wx = {
    getStorageSync: (key) => storage[key] || '',
    setStorageSync: (key, value) => {
      storage[key] = value;
    },
    removeStorageSync: (key) => {
      delete storage[key];
    },
    reLaunch: () => {
      relaunched += 1;
    },
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    cloud: {
      callHTTPFunction(opts) {
        const body = JSON.stringify({ ok: false, code: 'UNAUTHORIZED', msgKey: 'err.unauthorized' });
        opts.onChunkedReceived({ data: Buffer.from(body, 'utf8') });
        opts.success({ statusCode: 200, data: '' });
      },
    },
  };
  delete require.cache[require.resolve('../../../miniprogram/utils/ai-api')];
  const { chatStream } = require('../../../miniprogram/utils/ai-api');
  const events = [];
  await new Promise((resolve) => {
    chatStream({
      sessionId: 's1',
      question: 'q',
      lang: 'zh',
      onEvent: (event, data) => events.push({ event, data }),
      onFinish: () => resolve(),
    });
  });
  const error = events.find((item) => item.event === 'error');
  assert.strictEqual(error.data.code, 'UNAUTHORIZED');
  assert.strictEqual(storage.token, undefined);
  assert.strictEqual(relaunched, 1);
  delete global.wx;
  delete global.getApp;
  delete global.getCurrentPages;
});
