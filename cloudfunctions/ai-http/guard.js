'use strict';

const { AppError } = require('./errors');

// 命中即止：location 原文由数据层根除；这里只拦真正的敏感值（云文件地址/密钥），
// 不再拦 fileId/openid 等「字段名」——模型在拒答里复述字段名是正常行为，拦了会误报 AI_UNAVAILABLE。
const FORBIDDEN_PATTERNS = [
  { name: 'cloud-file', re: /cloud:\/\//i },
  { name: 'api-key', re: /\bsk-[A-Za-z0-9_-]{10,}/ },
];

function scan(text) {
  const s = String(text || '');
  for (const item of FORBIDDEN_PATTERNS) {
    if (item.re.test(s)) return item.name;
  }
  return null;
}

// 逐段发送前扫描：把上一段尾部 40 字符一起扫描，避免敏感串被 chunk 边界切开。
function createStreamGuard({ maxChars }) {
  let emitted = '';
  let tail = '';
  let truncated = false;
  return {
    push(delta) {
      const text = String(delta || '');
      if (!text) return '';
      const window = tail + text;
      const hit = scan(window);
      if (hit) throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, `guard blocked: ${hit}`);
      let out = text;
      const limit = maxChars || 1200;
      if (emitted.length + out.length > limit) {
        out = out.slice(0, Math.max(0, limit - emitted.length));
        truncated = true;
      }
      emitted += out;
      tail = (tail + text).slice(-40);
      return out;
    },
    finish(content) {
      const target = typeof content === 'string' ? content : emitted;
      const hit = scan(target);
      if (hit) throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, `guard blocked: ${hit}`);
      const limit = maxChars || 1200;
      const text = target.length > limit ? target.slice(0, limit) : target;
      return { text, truncated: truncated || target.length > limit };
    },
    get emitted() {
      return emitted;
    },
    get truncated() {
      return truncated;
    },
  };
}

function extractRefs(content, cats) {
  const text = String(content || '');
  const out = [];
  const seen = new Set();
  for (const cat of cats || []) {
    if (!cat || !cat.id || !cat.name) continue;
    if (seen.has(cat.id)) continue;
    if (text.indexOf(cat.name) < 0) continue;
    seen.add(cat.id);
    out.push({ id: cat.id, name: cat.name, campus: cat.campus || null });
    if (out.length >= 8) break;
  }
  return out;
}

function validSources(sources) {
  const out = [];
  const seen = new Set();
  for (const item of sources || []) {
    if (!item || typeof item.url !== 'string' || !/^https?:\/\//i.test(item.url)) continue;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    out.push({
      title: String(item.title || item.domain || '').slice(0, 120),
      url: item.url,
      domain: item.domain || '',
    });
    if (out.length >= 5) break;
  }
  return out;
}

module.exports = { FORBIDDEN_PATTERNS, scan, createStreamGuard, extractRefs, validSources };
