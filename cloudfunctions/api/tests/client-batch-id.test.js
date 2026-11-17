'use strict';

// 批量上传批次号：长度/字符集要和服务端校验（err.photo.invalidBatch）一致。
const test = require('node:test');
const assert = require('node:assert');
const { newBatchId, BATCH_ID_RE } = require('../../../miniprogram/utils/batch-id');

test('newBatchId：生成的批次号符合服务端校验，且不是固定值', () => {
  const a = newBatchId(1730000000000, 0.123456);
  const b = newBatchId(1730000000001, 0.987654);
  assert.match(a, BATCH_ID_RE);
  assert.match(b, BATCH_ID_RE);
  assert.notEqual(a, b);
  assert.ok(a.length <= 64);
});

test('newBatchId：random 被清理成空时也不会生成非法批次号', () => {
  const id = newBatchId(1730000000000, 0.000001);
  assert.match(id, BATCH_ID_RE);
  assert.equal(id, 'b_m2r1bz7k_00001');
});

test('BATCH_ID_RE：拒绝空格/中文/超长等非法值', () => {
  assert.equal(BATCH_ID_RE.test('b_1_ab12'), true);
  assert.equal(BATCH_ID_RE.test('bad id!'), false);
  assert.equal(BATCH_ID_RE.test('批次'), false);
  assert.equal(BATCH_ID_RE.test('x'.repeat(65)), false);
});
