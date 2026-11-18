const test = require('node:test');
const assert = require('node:assert');
const { createRouter } = require('../lib/router');
const { ApiError } = require('../lib/respond');

test('缺 action 返回 VALIDATION', async () => {
  const route = createRouter({});
  const out = await route({});
  assert.equal(out.ok, false);
  assert.equal(out.code, 'VALIDATION');
});

test('未知 action 返回 VALIDATION 且 msgKey 是 err.unknownAction', async () => {
  const route = createRouter({ ping: async () => ({ pong: true }) });
  const out = await route({ action: 'nope' });
  assert.equal(out.ok, false);
  assert.equal(out.msgKey, 'err.unknownAction');
});

test('已知 action 走 handler 并包成 ok(data)', async () => {
  const route = createRouter({ ping: async () => ({ pong: true }) });
  const out = await route({ action: 'ping' });
  assert.deepEqual(out, { ok: true, data: { pong: true } });
});

test('handler 抛 ApiError 时转成 fail 返回体（不抛到外层）', async () => {
  const route = createRouter({
    boom: async () => {
      throw new ApiError('FORBIDDEN', 'err.forbidden');
    },
  });
  const out = await route({ action: 'boom' });
  assert.deepEqual(out, { ok: false, code: 'FORBIDDEN', msgKey: 'err.forbidden' });
});

test('handler 抛普通异常时返回 INTERNAL 兜底（不泄露 message）', async () => {
  const route = createRouter({
    boom: async () => {
      throw new Error('内部细节不应外泄');
    },
  });
  const out = await route({ action: 'boom' });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'INTERNAL');
  assert.equal(out.msgKey, 'err.INTERNAL');
  assert.equal(out.message, undefined);
});

test('event 为 null 时不崩', async () => {
  const route = createRouter({});
  const out = await route(null);
  assert.equal(out.ok, false);
  assert.equal(out.code, 'VALIDATION');
});
