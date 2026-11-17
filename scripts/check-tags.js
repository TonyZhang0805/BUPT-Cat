#!/usr/bin/env node
'use strict';

// CI 门禁：性格标签注册表三处必须一致
//
// 约定：
//   - 客户端：miniprogram/utils/tags.js 导出 TAG_DEFS / TAG_KEYS / MAX_TAGS
//   - 云端：cloudfunctions/api/lib/seed-data.js 导出 TAG_KEYS
//           cloudfunctions/api/lib/cat-edit.js 导出 MAX_TAGS
//   - 两份词典：miniprogram/i18n/zh-Hans.js、miniprogram/i18n/en.js 各有一条 tag.<key>
//
// 检查项：key 集合与顺序一致、每只猫上限一致、双语 tag.<key> 齐全且无孤儿 key。
// 两个模块都能在纯 Node 下 require（不依赖 wx），所以直接 require 而不是解析源码。

const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CLIENT_TAGS = path.join(ROOT, 'miniprogram/utils/tags.js');
const SERVER_SEED = path.join(ROOT, 'cloudfunctions/api/lib/seed-data.js');
const SERVER_EDIT = path.join(ROOT, 'cloudfunctions/api/lib/cat-edit.js');
const ZH_PATH = path.join(ROOT, 'miniprogram/i18n/zh-Hans.js');
const EN_PATH = path.join(ROOT, 'miniprogram/i18n/en.js');

const errors = [];

// 原 5 个 key 是历史数据兼容契约：删除/改名会让老猫显示原始 key、重新提交被判非法。
// 新增标签可以，但这 5 个必须永远存在（顺序不变更不在检查范围）。
const LEGACY_TAG_KEYS = ['gentle', 'nervous', 'friendly', 'shy', 'foodie'];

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

function sameOrder(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

let client = null;
try {
  client = require(CLIENT_TAGS);
} catch (e) {
  fail(`无法加载 ${rel(CLIENT_TAGS)}：${e.message}`);
}
const clientKeys = client && Array.isArray(client.TAG_KEYS) ? client.TAG_KEYS.slice() : [];

// ---------- 1. 客户端注册表自洽 ----------
if (!clientKeys.length) {
  fail('客户端 TAG_KEYS 为空');
}
if (uniq(clientKeys).length !== clientKeys.length) {
  fail('客户端 TAG_KEYS 有重复 key');
}
const missingLegacy = LEGACY_TAG_KEYS.filter((key) => clientKeys.indexOf(key) < 0);
if (clientKeys.length && missingLegacy.length) {
  fail(`原有标签 key 不能删除/改名，缺少：${missingLegacy.join(', ')}`);
}
if (client) {
  const defs = Array.isArray(client.TAG_DEFS) ? client.TAG_DEFS : [];
  if (defs.length !== clientKeys.length) {
    fail(`TAG_DEFS 有 ${defs.length} 条，TAG_KEYS 有 ${clientKeys.length} 个，数量不一致`);
  }
  defs.forEach((def) => {
    if (!def || !def.key) {
      fail('TAG_DEFS 存在缺少 key 的条目');
      return;
    }
    if (def.labelKey !== `tag.${def.key}`) {
      fail(`TAG_DEFS「${def.key}」的 labelKey 应为 tag.${def.key}，实际 ${def.labelKey}`);
    }
  });
  if (!Number.isInteger(client.MAX_TAGS) || client.MAX_TAGS < 1) {
    fail('客户端 MAX_TAGS 必须是正整数');
  }
}

// ---------- 2. 服务端白名单 / 上限一致 ----------
let serverSeed = null;
let serverEdit = null;
try {
  serverSeed = require(SERVER_SEED);
} catch (e) {
  fail(`无法加载 ${rel(SERVER_SEED)}：${e.message}`);
}
try {
  serverEdit = require(SERVER_EDIT);
} catch (e) {
  fail(`无法加载 ${rel(SERVER_EDIT)}：${e.message}`);
}

const serverKeys = serverSeed && Array.isArray(serverSeed.TAG_KEYS) ? serverSeed.TAG_KEYS.slice() : [];
const onlyClient = clientKeys.filter((key) => serverKeys.indexOf(key) < 0);
const onlyServer = serverKeys.filter((key) => clientKeys.indexOf(key) < 0);
if (onlyClient.length) fail(`以下标签客户端有、云端没有：${onlyClient.join(', ')}`);
if (onlyServer.length) fail(`以下标签云端有、客户端没有：${onlyServer.join(', ')}`);
if (clientKeys.length && serverKeys.length && !sameOrder(clientKeys, serverKeys)) {
  fail(`TAG_KEYS 顺序不一致：客户端 [${clientKeys.join(', ')}] / 云端 [${serverKeys.join(', ')}]`);
}

if (client && serverEdit) {
  if (serverEdit.MAX_TAGS !== client.MAX_TAGS) {
    fail(`MAX_TAGS 不一致：客户端 ${client.MAX_TAGS} / 云端 ${serverEdit.MAX_TAGS}`);
  }
  if (clientKeys.length && client.MAX_TAGS > clientKeys.length) {
    fail(`MAX_TAGS(${client.MAX_TAGS}) 不能大于标签总数(${clientKeys.length})`);
  }
}

// ---------- 3. 双语 tag.<key> 齐全、无孤儿 key ----------
let zh = null;
let en = null;
try {
  zh = require(ZH_PATH);
} catch (e) {
  fail(`无法加载 ${rel(ZH_PATH)}：${e.message}`);
}
try {
  en = require(EN_PATH);
} catch (e) {
  fail(`无法加载 ${rel(EN_PATH)}：${e.message}`);
}

for (const key of clientKeys) {
  const dictKey = `tag.${key}`;
  if (zh && !(dictKey in zh)) fail(`zh-Hans 缺少标签文案：${dictKey}`);
  if (en && !(dictKey in en)) fail(`en 缺少标签文案：${dictKey}`);
}

[['zh-Hans', zh], ['en', en]].forEach(([name, dict]) => {
  if (!dict) return;
  Object.keys(dict)
    .filter((key) => key.indexOf('tag.') === 0 && clientKeys.indexOf(key.slice(4)) < 0)
    .forEach((key) => fail(`${name} 存在注册表里没有的孤儿标签：${key}`));
});

// ---------- 输出 ----------
if (errors.length) {
  console.error(`\n[tags] ${errors.length} 个错误:`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  process.exit(1);
}
console.log(
  `[tags] OK — 客户端 ${clientKeys.length} key / 云端一致，每只猫最多 ${client.MAX_TAGS} 个，tag.<key> 中英文案齐全`
);
