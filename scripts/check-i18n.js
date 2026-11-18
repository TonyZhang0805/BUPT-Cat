#!/usr/bin/env node
'use strict';

// CI 门禁：词典完整性 + 用到的 key 必须存在 + 插值占位符一致。
// 任一失败 → exit 1。

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ZH_PATH = path.join(ROOT, 'miniprogram/i18n/zh-Hans.js');
const EN_PATH = path.join(ROOT, 'miniprogram/i18n/en.js');

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'miniprogram_npm' || entry.name === 'tests') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, exts, out);
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

function placeholders(tpl) {
  const set = new Set();
  const re = /\{(\w+)\}/g;
  let m;
  while ((m = re.exec(tpl))) set.add(m[1]);
  return [...set].sort();
}

function rel(p) {
  return path.relative(ROOT, p);
}

// ---------- 1. 词典加载 ----------
const zh = require(ZH_PATH);
const en = require(EN_PATH);

for (const [file, dict] of [[ZH_PATH, zh], [EN_PATH, en]]) {
  for (const [k, v] of Object.entries(dict)) {
    if (typeof v !== 'string' || !v.trim()) fail(`${rel(file)}: key "${k}" 的值必须是非空字符串`);
  }
}

// ---------- 2. en 必须是 zh 的超集 ----------
const zhKeys = Object.keys(zh);
const enKeys = Object.keys(en);
for (const k of zhKeys) {
  if (!(k in en)) fail(`en 缺少 key: ${k}（zh-Hans 有）`);
}
for (const k of enKeys) {
  if (!(k in zh)) warnings.push(`en 多出 key: ${k}（zh-Hans 没有，允许但可能是拼写错误）`);
}

// ---------- 3. 插值占位符必须一致 ----------
for (const k of zhKeys) {
  if (!(k in en)) continue;
  const a = placeholders(zh[k]).join(',');
  const b = placeholders(en[k]).join(',');
  if (a !== b) fail(`key "${k}" 的占位符不一致: zh=[${a}] en=[${b}]`);
}

// ---------- 4. 代码里用到的 key 必须存在 ----------
const KEY_RE = /['"`]([a-zA-Z][\w.]*\.[a-zA-Z][\w.]*)['"`]/g;

// 4a. 云函数里的 err.<...> 字面量
for (const file of walk(path.join(ROOT, 'cloudfunctions'), ['.js'])) {
  const src = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = KEY_RE.exec(src))) {
    const key = m[1];
    if (!key.startsWith('err.')) continue;
    if (!(key in zh)) fail(`${rel(file)}: 用到的 key "${key}" 不在 zh-Hans 词典里`);
  }
}

// 4b. 小程序里 t('...') 用到的 key（js + wxml）
const T_RE = /\bt\(\s*['"`]([^'"`]+)['"`]/g;
for (const file of walk(path.join(ROOT, 'miniprogram'), ['.js', '.wxml'])) {
  if (file === ZH_PATH || file === EN_PATH) continue;
  const src = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = T_RE.exec(src))) {
    const key = m[1];
    if (key.indexOf('${') >= 0) continue; // 动态拼接的 key，静态扫描无法判定
    if (!(key in zh)) fail(`${rel(file)}: t('${key}') 不在 zh-Hans 词典里`);
  }
}

// 4c. 客户端「运行时拼出来」的 key 静态来源：msgKey / showStage / *Key 字段
//     （v2.13.4 门禁硬化：这些不在 t() 里，旧检查完全看不到）
const CLIENT_KEY_RES = [
  { re: /\bmsgKey\s*[:=]\s*['"`]([^'"`]+)['"`]/g, label: 'msgKey' },
  { re: /\bshowStage\(\s*['"`]([^'"`]+)['"`]/g, label: 'showStage' },
  { re: /(?:labelKey|titleKey|emptyTextKey|errorKey|navTitleKey)\s*:\s*['"`]([^'"`]+)['"`]/g, label: 'key 字段' },
];
for (const file of walk(path.join(ROOT, 'miniprogram'), ['.js'])) {
  if (file === ZH_PATH || file === EN_PATH) continue;
  const src = fs.readFileSync(file, 'utf8');
  CLIENT_KEY_RES.forEach(({ re, label }) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      const key = m[1];
      if (key.indexOf('${') >= 0) continue;
      if (!(key in zh)) fail(`${rel(file)}: ${label} 引用的 key "${key}" 不在 zh-Hans 词典里`);
    }
  });
}

// 4d. WXML 静态 title-key（动态 {{...}} 跳过）
const TITLE_RE = /title-key\s*=\s*"([^"{]+)"/g;
for (const file of walk(path.join(ROOT, 'miniprogram'), ['.wxml'])) {
  const src = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = TITLE_RE.exec(src))) {
    const key = m[1].trim();
    if (!(key in zh)) fail(`${rel(file)}: title-key="${key}" 不在 zh-Hans 词典里`);
  }
}

// ---------- 5. 自检：t() 的插值与兜底行为 ----------
global.wx = {
  getStorageSync: () => '',
  getAppBaseInfo: () => ({ language: 'zh_CN' }),
  getSystemInfoSync: () => ({ language: 'zh_CN' }),
  setStorageSync: () => {},
};
const i18n = require(path.join(ROOT, 'miniprogram/utils/i18n.js'));
(function selfTest() {
  const zhOut = i18n.t('comment.count', { n: 3 });
  if (zhOut !== '3 条评论') fail(`t('comment.count',{n:3}) 期望 "3 条评论"，实际 "${zhOut}"`);
  i18n.setLang('en');
  const enOut = i18n.t('comment.count', { n: 3 });
  if (enOut !== '3 comments') fail(`EN t('comment.count',{n:3}) 期望 "3 comments"，实际 "${enOut}"`);
  i18n.setLang('zh-Hans');
})();

// ---------- 输出 ----------
for (const w of warnings) console.warn(`[warn] ${w}`);
if (errors.length) {
  console.error(`\n[i18n] ${errors.length} 个错误:`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  process.exit(1);
}
console.log(`[i18n] OK — zh ${zhKeys.length} keys / en ${enKeys.length} keys，占位符一致，代码引用全部存在`);
