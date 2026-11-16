const test = require('node:test');
const assert = require('node:assert');
const { ok, fail, ApiError } = require('../lib/respond');

test('ok 包装成 { ok: true, data }', () => {
  assert.deepEqual(ok({ a: 1 }), { ok: true, data: { a: 1 } });
  assert.deepEqual(ok(), { ok: true, data: null });
});

test('fail 只带 code 与 msgKey，不带 message', () => {
  assert.deepEqual(fail('VALIDATION', 'err.validation'), {
    ok: false,
    code: 'VALIDATION',
    msgKey: 'err.validation',
  });
});

test('fail 的 message 只用于日志，仍不进返回体顶层以外的地方', () => {
  const out = fail('NOT_FOUND', 'err.cat.notFound', 'cat c9 not found');
  assert.equal(out.ok, false);
  assert.equal(out.message, 'cat c9 not found');
});

test('ApiError 携带 code 与 msgKey，可被 toResult 转成 fail 返回体', () => {
  const err = new ApiError('UNAUTHORIZED', 'err.unauthorized');
  assert.equal(err.code, 'UNAUTHORIZED');
  assert.equal(err.msgKey, 'err.unauthorized');
  assert.deepEqual(err.toResult(), { ok: false, code: 'UNAUTHORIZED', msgKey: 'err.unauthorized' });
});
