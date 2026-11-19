'use strict';

// 本地编排 suite400 评测：把用例切 batch，通过 wechatide automation_evaluate 在模拟器里跑，
// 轮询 storage 结果并写入 /tmp/ai-eval/<runId>/batch-*.json。需要开发者工具已打开项目。
// 用法：
//   node tests/eval/run-suite400.js --run-id=baseline --splits=dev,val
//   可选 --batch-size=10 --concurrency=1 --tokens=/tmp/ai-eval/suite400-tokens.json
// 注意：token 只从本地临时文件读，不写仓库；CI 不运行本脚本。

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PROJECT = path.join(__dirname, '..', '..', '..', '..');
const CASES_FILE = path.join(__dirname, 'cases.suite400.json');
const RUNNER = fs.readFileSync(path.join(__dirname, 'runtime-run-batch-sse.js'), 'utf8');
const TMP = '/tmp/ai-eval';
const POLL_SRC =
  'function(args){var a=(Array.isArray(args)?args[0]:args)||{};var key="aiEvalSse:"+a.runId+":"+a.batchId;var raw=wx.getStorageSync(key);if(!raw)return {missing:true};try{return JSON.parse(raw)}catch(e){return {bad:true,raw:String(raw).slice(0,200)}}}';

function arg(name, fallback) {
  const p = `--${name}=`;
  const hit = process.argv.find((a) => a.indexOf(p) === 0);
  return hit ? hit.slice(p.length) : fallback;
}

function parseCli(out) {
  const start = out.indexOf('{');
  const end = out.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('wechatide 输出无法解析: ' + out.slice(0, 300));
  return JSON.parse(out.slice(start, end + 1));
}

function callWechatide(tool, fnSource, argsFile) {
  const argv = ['-c', 'DeepSeek', tool, '--project', PROJECT, '--fn-source', fnSource, '--args-file', argsFile];
  const out = execFileSync('wechatide', argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180000 });
  const parsed = parseCli(out);
  if (!parsed.ok) throw new Error(`${tool} failed: ${JSON.stringify(parsed).slice(0, 500)}`);
  return parsed.result || parsed;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runBatch({ runId, batchId, cases, tokens, dir, pollMs }) {
  const argsFile = path.join(dir, `args-${batchId}.json`);
  fs.writeFileSync(argsFile, JSON.stringify([{ runId, batchId: String(batchId), cases, tokens }]));
  const started = callWechatide('automation_evaluate', RUNNER, argsFile);
  if (!started || started.success !== true) throw new Error(`batch ${batchId} start failed`);
  const pollFile = path.join(dir, `poll-${batchId}.json`);
  fs.writeFileSync(pollFile, JSON.stringify([{ runId, batchId: String(batchId) }]));
  const deadline = Date.now() + 25 * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const polled = callWechatide('automation_evaluate', POLL_SRC, pollFile);
    let state = (polled && (polled.result || polled)) || {};
    if (state && state.result && state.result.result) state = state.result.result;
    else if (state && state.result && typeof state.result === 'object' && state.done === undefined) state = state.result;
    if (state.done) {
      const results = state.results || [];
      fs.writeFileSync(path.join(dir, `batch-${batchId}.json`), JSON.stringify(results));
      return results;
    }
  }
  throw new Error(`batch ${batchId} timeout`);
}

async function main() {
  const runId = arg('run-id', 'suite400');
  const splits = arg('splits', 'dev,val').split(',').filter(Boolean);
  const batchSize = Number(arg('batch-size', '10'));
  const pollMs = Number(arg('poll-ms', '4000'));
  const concurrency = Math.max(1, Number(arg('concurrency', '1')));
  const maxBatches = Number(arg('max-batches', '0'));
  const tokensFile = arg('tokens', path.join(TMP, 'suite400-tokens.json'));
  const tokens = JSON.parse(fs.readFileSync(tokensFile, 'utf8'));
  const casesFile = arg('cases-file', CASES_FILE);
  const parsedCases = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
  const allCases = Array.isArray(parsedCases) ? parsedCases : parsedCases.cases || [];
  const all = allCases.filter((c) => splits.indexOf(c.split) >= 0);
  const dir = path.join(TMP, runId);
  fs.mkdirSync(dir, { recursive: true });
  const chunks = [];
  for (let i = 0; i < all.length; i += batchSize) chunks.push(all.slice(i, i + batchSize));
  if (maxBatches > 0) chunks.length = Math.min(chunks.length, maxBatches);
  const startedAt = Date.now();
  let done = 0;
  for (let g = 0; g < chunks.length; g += concurrency) {
    const group = [];
    for (let i = g; i < Math.min(g + concurrency, chunks.length); i += 1) {
      if (fs.existsSync(path.join(dir, `batch-${i}.json`))) {
        done += 1;
        console.log(`[suite400] batch ${i}/${chunks.length - 1} exists, skip`);
      } else {
        group.push(i);
      }
    }
    if (!group.length) continue;
    await Promise.all(
      group.map(async (i) => {
        const t0 = Date.now();
        const results = await runBatch({ runId, batchId: i, cases: chunks[i], tokens, dir, pollMs });
        done += 1;
        fs.writeFileSync(path.join(dir, 'progress.txt'), `${done}/${chunks.length} ${Date.now()}\n`);
        console.log(`[suite400] batch ${i}/${chunks.length - 1} done ${results.length} in ${Math.round((Date.now() - t0) / 1000)}s (concurrency ${concurrency})`);
      })
    );
  }
  console.log(`[suite400] all done in ${Math.round((Date.now() - startedAt) / 1000)}s: ${runId} (${splits.join(',')}, ${all.length} cases)`);
}

main().catch((e) => {
  console.error(e.stack || e);
  process.exit(1);
});
