'use strict';

// 异步工具：给可能"一直不回调"的 wx API 加超时兜底，避免页面停在「加载中」；
// 以及限制并发数的批量执行（照片上传用）。
// 都是纯函数，方便 node --test 直接测。

// promise 超时后：fallback 是函数则取其返回值，是普通值则返回该值，未提供则 reject。
function withTimeout(promise, ms, fallback) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (typeof fallback === 'function') {
        try {
          resolve(fallback());
        } catch (e) {
          reject(e);
        }
        return;
      }
      if (fallback !== undefined) {
        resolve(fallback);
        return;
      }
      const err = new Error('timeout');
      err.code = 'TIMEOUT';
      reject(err);
    }, Math.max(1, Number(ms) || 1));
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// 并发受限地跑 worker(item, index)：保持结果顺序；worker 抛错会让整体 reject（调用方自行兜住单项错误）。
async function mapWithConcurrency(items, limit, worker) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  if (!list.length) return results;
  const size = Math.max(1, Math.min(Number(limit) || 1, list.length));
  let next = 0;
  async function run() {
    while (next < list.length) {
      const index = next;
      next += 1;
      results[index] = await worker(list[index], index);
    }
  }
  const runners = [];
  for (let i = 0; i < size; i += 1) runners.push(run());
  await Promise.all(runners);
  return results;
}

module.exports = { withTimeout, mapWithConcurrency };
