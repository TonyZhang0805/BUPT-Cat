'use strict';

// 客户端异步工具：超时兜底（避免页面永远停在「加载中」）与并发受限执行。
const test = require('node:test');
const assert = require('node:assert');

const { withTimeout, mapWithConcurrency } = require('../../../miniprogram/utils/async');

test('withTimeout：按时完成时返回原结果', async () => {
  const out = await withTimeout(Promise.resolve('ok'), 1000, 'fallback');
  assert.equal(out, 'ok');
});

test('withTimeout：超时走 fallback（值 / 函数），不会一直挂起', async () => {
  const never = new Promise(() => {});
  const a = await withTimeout(never, 20, 'fallback');
  assert.equal(a, 'fallback');
  const b = await withTimeout(new Promise(() => {}), 20, () => 'fn-fallback');
  assert.equal(b, 'fn-fallback');
});

test('withTimeout：无 fallback 时超时抛 TIMEOUT；原 Promise 拒绝原样抛出', async () => {
  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 20),
    (e) => e.code === 'TIMEOUT'
  );
  await assert.rejects(
    () => withTimeout(Promise.reject(new Error('boom')), 1000),
    /boom/
  );
});

test('mapWithConcurrency：保持结果顺序，并发数不超过上限', async () => {
  let running = 0;
  let maxRunning = 0;
  const items = [1, 2, 3, 4, 5, 6];
  const out = await mapWithConcurrency(items, 2, async (item) => {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    await new Promise((resolve) => setTimeout(resolve, 10));
    running -= 1;
    return item * 10;
  });
  assert.deepEqual(out, [10, 20, 30, 40, 50, 60]);
  assert.ok(maxRunning <= 2, `并发数超过上限：${maxRunning}`);
  assert.ok(maxRunning >= 2, '并发没有生效');
});

test('mapWithConcurrency：空列表直接返回空数组；limit 非法时退化为 1', async () => {
  assert.deepEqual(await mapWithConcurrency([], 3, async () => 1), []);
  const out = await mapWithConcurrency([1, 2], 0, async (item) => item + 1);
  assert.deepEqual(out, [2, 3]);
});
