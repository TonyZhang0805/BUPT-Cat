// 批量上传批次号：同一次选图上传的多张照片共用一个 batchId，
// 审核中心据此把「一次提交」合成一条审核条目（见云函数 uploadPhoto / listPending）。

const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function newBatchId(now, random) {
  const ts = Number(now === undefined ? Date.now() : now).toString(36);
  const rnd = String(random === undefined ? Math.random() : random)
    .replace(/[^a-z0-9]/gi, '')
    .slice(2, 8);
  return `b_${ts}_${rnd || '0'}`;
}

module.exports = { BATCH_ID_RE, newBatchId };
