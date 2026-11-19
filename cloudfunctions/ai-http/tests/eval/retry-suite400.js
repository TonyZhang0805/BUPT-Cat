'use strict';

// 基础设施失败重跑：只挑 runner 报 NETWORK/timeout/空结果的用例，生成 retry cases 文件；
// 跑完后把 retry 结果合并回原 run 的 batch-*.json，再重新 score（测试集政策允许基础设施失败重跑）。
// 用法：
//   node retry-suite400.js <runId>
//   node retry-suite400.js <runId> --merge <retryRunId>

const fs = require('fs');
const path = require('path');

const CASES = path.join(__dirname, 'cases.suite400.json');
const TMP = '/tmp/ai-eval';
const runId = process.argv[2];
if (!runId) {
  console.error('usage: node retry-suite400.js <runId> [--merge <retryRunId>]');
  process.exit(1);
}
const mergeIdx = process.argv.indexOf('--merge');
const mergeRun = mergeIdx > 0 ? process.argv[mergeIdx + 1] : null;

function readBatches(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!/^batch-\d+\.json$/.test(f)) continue;
    const rows = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    out.push({ file: path.join(dir, f), rows: Array.isArray(rows) ? rows : [] });
  }
  return out;
}

function isInfra(row) {
  const turns = row.turns || [];
  const hasError = !!row.error || turns.some((t) => t && (t.error || t.callError));
  const empty = turns.length > 0 && turns.every((t) => !t.content);
  const network = turns.some((t) => t && t.error && /NETWORK|timeout|fail/i.test(JSON.stringify(t.error)));
  return hasError || (empty && network) || row.error === 'runner_failed';
}

if (!mergeRun) {
  const cases = JSON.parse(fs.readFileSync(CASES, 'utf8')).cases;
  const byId = new Map(cases.map((c) => [c.id, c]));
  const ids = new Set();
  const present = new Set();
  for (const b of readBatches(path.join(TMP, runId))) {
    for (const row of b.rows) {
      present.add(row.id);
      if (isInfra(row)) ids.add(row.id);
    }
  }
  const list = [...ids].map((id) => byId.get(id)).filter(Boolean);
  // 整批没写回 / 缺少结果的用例也补跑（只针对本次 run 的 dev+val，不含未跑的 test）
  for (const c of cases) {
    if (present.has(c.id)) continue;
    if (c.split === 'test') continue;
    list.push(c);
  }
  const outFile = path.join(TMP, `${runId}-retry-cases.json`);
  fs.writeFileSync(outFile, JSON.stringify(list));
  console.log(JSON.stringify({ runId, infraCases: list.length, file: outFile }, null, 2));
  if (list.length) {
    console.log(`node cloudfunctions/ai-http/tests/eval/run-suite400.js --run-id=${runId}-retry --splits=dev,val,test --cases-file=${outFile} --batch-size=5 --concurrency=1`);
  }
} else {
  const retryDir = path.join(TMP, mergeRun);
  const retryRows = new Map();
  for (const b of readBatches(retryDir)) for (const row of b.rows) retryRows.set(row.id, row);
  let replaced = 0;
  for (const b of readBatches(path.join(TMP, runId))) {
    let changed = false;
    const rows = b.rows.map((row) => {
      if (!retryRows.has(row.id)) return row;
      const next = retryRows.get(row.id);
      if (!isInfra(next)) {
        replaced += 1;
        changed = true;
        return next;
      }
      return row;
    });
    if (changed) fs.writeFileSync(b.file, JSON.stringify(rows));
  }
  console.log(JSON.stringify({ merged: replaced, from: mergeRun, into: runId }, null, 2));
}
