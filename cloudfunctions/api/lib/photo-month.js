'use strict';

// 照片拍摄月份（PRD v2.2）：只精确到「年-月」，存 'YYYY-MM' 字符串。
//
// 为什么存字符串而不是时间戳：
//   - 用户只选月份，不存在具体日/时区问题；分组/排序直接按字符串比较；
//   - 老照片没有该字段时，读取侧用 currentMonth() 兜底（迁移 action 会把存量补齐）。
//
// 规则：格式必须 YYYY-MM；且不能晚于当前月（客户端 picker 也用 end 限制），
// 非法/未来月份由 handler 抛 VALIDATION err.photo.monthInvalid。

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

// 当前月按 UTC+8 计算，与看板「本月」口径一致
function currentMonth(now) {
  const ms = typeof now === 'number' ? now : Date.now();
  const d = new Date(ms + 8 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

function isValidMonth(value) {
  if (typeof value !== 'string') return false;
  const m = MONTH_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  return year >= 2000 && year <= 2100;
}

// 上传/提交时解析客户端传的月份：
//   - 不传（undefined/null/空串）→ 默认当前月；
//   - 非法格式或未来月份 → null（handler 报 VALIDATION）。
function resolveTakenMonth(value, now) {
  if (value === undefined || value === null || value === '') return currentMonth(now);
  if (!isValidMonth(value)) return null;
  if (value > currentMonth(now)) return null;
  return value;
}

// 读取侧兜底：老照片没有 takenMonth 时按当前月显示，避免界面出现空标题
function photoMonth(photo, now) {
  return photo && isValidMonth(photo.takenMonth) ? photo.takenMonth : currentMonth(now);
}

module.exports = { MONTH_RE, currentMonth, isValidMonth, resolveTakenMonth, photoMonth };
