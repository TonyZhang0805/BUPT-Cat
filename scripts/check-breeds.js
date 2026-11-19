#!/usr/bin/env node
'use strict';

// CI 门禁（PRD §9.1）：客户端 / 云端品种目录 key 集合必须完全一致，
// 并且每个 breed.<key> 在中英两份词典里都存在。
//
// 约定：
//   - 客户端：miniprogram/utils/breeds.js 导出 BREED_KEYS（39 个非 null key）
//   - 云端：cloudfunctions/api/lib/breeds.js 导出 BREED_KEYS（39 个非 null key，
//     null 表示「未知」，不在数组里）
//   - 两份词典：miniprogram/i18n/zh-Hans.js、miniprogram/i18n/en.js
//
// 后端 PR-B 尚未合并时本脚本会报错提示（属预期），最终由 lead 在合并后跑。

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CLIENT_BREEDS = path.join(ROOT, 'miniprogram/utils/breeds.js');
const SERVER_BREEDS = path.join(ROOT, 'cloudfunctions/api/lib/breeds.js');
const AI_HTTP_BREEDS = path.join(ROOT, 'cloudfunctions/ai-http/data.js');
const ZH_PATH = path.join(ROOT, 'miniprogram/i18n/zh-Hans.js');
const EN_PATH = path.join(ROOT, 'miniprogram/i18n/en.js');

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function rel(p) {
  return path.relative(ROOT, p);
}

function uniq(list) {
  const out = [];
  (list || []).forEach((item) => {
    if (item && out.indexOf(item) < 0) out.push(item);
  });
  return out;
}

// 从云端 lib/breeds.js 的导出里提取 39 个非 null key。
// 主用 BREED_KEYS；兼容 BREED_GROUPS（[{key, breeds:[...]}] 或 [{key, keys:[...]}]）
// 与 BREEDS（字符串数组 / 对象）等实现写法。
function extractServerKeys(mod) {
  if (!mod) return null;
  if (Array.isArray(mod.BREED_KEYS)) return uniq(mod.BREED_KEYS);
  if (Array.isArray(mod.BREEDS)) {
    return uniq(mod.BREEDS.map((item) => (typeof item === 'string' ? item : item && (item.key || item.breed))));
  }
  const groups = mod.BREED_GROUPS || mod.GROUPS;
  if (Array.isArray(groups)) {
    const flat = [];
    groups.forEach((group) => {
      if (!group) return;
      const keys = group.breeds || group.keys;
      if (Array.isArray(keys)) keys.forEach((key) => flat.push(typeof key === 'string' ? key : key && (key.key || key.breed)));
    });
    return uniq(flat);
  }
  if (groups && typeof groups === 'object') {
    const flat = [];
    Object.keys(groups).forEach((name) => {
      const keys = groups[name];
      if (Array.isArray(keys)) keys.forEach((key) => flat.push(typeof key === 'string' ? key : key && (key.key || key.breed)));
    });
    return uniq(flat);
  }
  return null;
}

// ---------- 1. 客户端目录 ----------
if (!fs.existsSync(CLIENT_BREEDS)) {
  fail(`缺少客户端品种目录：${rel(CLIENT_BREEDS)}`);
}
let client = null;
try {
  client = require(CLIENT_BREEDS);
} catch (e) {
  fail(`无法加载 ${rel(CLIENT_BREEDS)}：${e.message}`);
}
const clientKeys = client && Array.isArray(client.BREED_KEYS) ? uniq(client.BREED_KEYS) : [];
if (clientKeys.length !== 39) {
  fail(`客户端 BREED_KEYS 应为 39 个非 null key，实际 ${clientKeys.length} 个`);
}

// 客户端内部自洽：BREED_GROUPS 里的非 null key 必须与 BREED_KEYS 完全一致
if (client && Array.isArray(client.BREED_GROUPS)) {
  const grouped = [];
  client.BREED_GROUPS.forEach((group) => {
    (group.keys || []).forEach((key) => {
      if (key) grouped.push(key);
    });
  });
  const groupedKeys = uniq(grouped);
  if (groupedKeys.length !== clientKeys.length || groupedKeys.some((key) => clientKeys.indexOf(key) < 0)) {
    fail('客户端 BREED_GROUPS 与 BREED_KEYS 不一致（品种目录内部错误）');
  }
}

// ---------- 2. 云端目录 ----------
if (!fs.existsSync(SERVER_BREEDS)) {
  fail(
    `云端品种目录尚未实现：${rel(SERVER_BREEDS)} 不存在。\n` +
      '      该文件由 api-dev（PR-B）提供，导出 BREED_KEYS（39 个非 null key）；' +
      '后端合并后重跑本脚本即可。'
  );
} else {
  let server = null;
  try {
    server = require(SERVER_BREEDS);
  } catch (e) {
    fail(`无法加载 ${rel(SERVER_BREEDS)}：${e.message}`);
  }
  const serverKeys = extractServerKeys(server);
  if (!serverKeys) {
    fail(`无法从 ${rel(SERVER_BREEDS)} 提取品种 key（请导出 BREED_KEYS 数组）`);
  } else {
    const onlyClient = clientKeys.filter((key) => serverKeys.indexOf(key) < 0);
    const onlyServer = serverKeys.filter((key) => clientKeys.indexOf(key) < 0);
    if (onlyClient.length) fail(`以下 key 客户端有、云端没有：${onlyClient.join(', ')}`);
    if (onlyServer.length) fail(`以下 key 云端有、客户端没有：${onlyServer.join(', ')}`);
  }
}

// ---------- 2b. ai-http 独立品种副本（docs/ai 要求） ----------
if (!fs.existsSync(AI_HTTP_BREEDS)) {
  fail(`缺少 ai-http 品种副本：${rel(AI_HTTP_BREEDS)}`);
} else {
  let ai = null;
  try {
    ai = require(AI_HTTP_BREEDS);
  } catch (e) {
    fail(`无法加载 ${rel(AI_HTTP_BREEDS)}：${e.message}`);
  }
  const aiKeys = ai && Array.isArray(ai.BREED_KEYS) ? uniq(ai.BREED_KEYS) : [];
  if (aiKeys.length !== 39) {
    fail(`ai-http BREED_KEYS 应为 39 个非 null key，实际 ${aiKeys.length} 个`);
  } else {
    const onlyClient = clientKeys.filter((key) => aiKeys.indexOf(key) < 0);
    const onlyAi = aiKeys.filter((key) => clientKeys.indexOf(key) < 0);
    if (onlyClient.length) fail(`以下 key 客户端有、ai-http 没有：${onlyClient.join(', ')}`);
    if (onlyAi.length) fail(`以下 key ai-http 有、客户端没有：${onlyAi.join(', ')}`);
  }
  if (ai && typeof ai.breedCatalog === 'function' && ai.breedCatalog().length !== 40) {
    fail(`ai-http breedCatalog 应为 40 项（39 key + 未知 null），实际 ${ai.breedCatalog().length}`);
  }
}

// ---------- 3. 每个 breed.<key> 双语都存在 ----------
const zh = require(ZH_PATH);
const en = require(EN_PATH);
const dictionaryKeys = clientKeys.concat(['unknown']); // 「未知」是界面选项，也需要文案
for (const key of dictionaryKeys) {
  const dictKey = 'breed.' + key;
  if (!(dictKey in zh)) fail(`zh-Hans 缺少品种文案：${dictKey}`);
  if (!(dictKey in en)) fail(`en 缺少品种文案：${dictKey}`);
}
if (client) {
  (client.BREED_GROUPS || []).forEach((group) => {
    const nameKey = group.nameKey;
    if (!nameKey) return;
    if (!(nameKey in zh)) fail(`zh-Hans 缺少品种分组文案：${nameKey}`);
    if (!(nameKey in en)) fail(`en 缺少品种分组文案：${nameKey}`);
  });
}

// 云端/客户端条数提示（未知 = null 不参与比较）
if (clientKeys.length === 39) warnings.push('品种目录 39 个 key + 未知(null) = 40 项，符合 PRD §2 决策 1');

// ---------- 输出 ----------
for (const w of warnings) console.warn(`[info] ${w}`);
if (errors.length) {
  console.error(`\n[breeds] ${errors.length} 个错误:`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  process.exit(1);
}
console.log(
  `[breeds] OK — 客户端 ${clientKeys.length} key / 云端一致，breed.<key> 中英文案齐全（含未知共 ${dictionaryKeys.length} 项）`
);
