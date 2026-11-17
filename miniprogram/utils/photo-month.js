// 照片拍摄月份（PRD v2.2）：与云端 lib/photo-month.js 同口径，存 'YYYY-MM'。
// 这里只做客户端需要的三件事：本月默认值、月份文案、按月分组/筛选。
const { t } = require('./i18n');

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

// 当前月按 UTC+8 计算（与看板/云函数一致）
function currentMonth(now) {
  const ms = typeof now === 'number' ? now : Date.now();
  const d = new Date(ms + 8 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

function isValidMonth(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  return year >= 2000 && year <= 2100;
}

// 老照片没有 takenMonth 时兜底本月，保证分组标题不为空
function photoMonth(photo, now) {
  return photo && isValidMonth(photo.takenMonth) ? photo.takenMonth : currentMonth(now);
}

// 月份标题：中文「2026年11月」，英文「2026-11」
function monthLabel(month, now) {
  const key = isValidMonth(month) ? month : currentMonth(now);
  const parts = key.split('-');
  return t('gallery.monthTitle', { y: Number(parts[0]), m: Number(parts[1]) });
}

// 按月份倒序分组（现在 → 过去）；月份内保持服务端返回顺序
function groupPhotosByMonth(photos, now) {
  const buckets = {};
  (photos || []).forEach((photo) => {
    if (!photo) return;
    const key = photoMonth(photo, now);
    if (!buckets[key]) buckets[key] = [];
    buckets[key].push(photo);
  });
  return Object.keys(buckets)
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .map((key) => ({ key, items: buckets[key] }));
}

// 月份多选筛选：空数组 = 全部
function filterGroupsByMonths(groups, selected) {
  const keys = selected || [];
  if (!keys.length) return (groups || []).slice();
  const set = new Set(keys);
  return (groups || []).filter((group) => set.has(group.key));
}

// 详情页照片墙折叠：最多 3 行；管理员 2 列、普通用户 3 列
const PHOTO_ROWS = 3;
const COLUMNS_ADMIN = 2;
const COLUMNS_USER = 3;

function photoDisplayLimit(isAdmin) {
  return (isAdmin ? COLUMNS_ADMIN : COLUMNS_USER) * PHOTO_ROWS;
}

// 返回 { display, overflow, limit }：正好 3 行时不显示展开按钮
function collapsePhotos(photos, isAdmin) {
  const list = photos || [];
  const limit = photoDisplayLimit(isAdmin);
  return {
    display: list.slice(0, limit),
    overflow: list.length > limit,
    limit,
  };
}

module.exports = {
  currentMonth,
  isValidMonth,
  photoMonth,
  monthLabel,
  groupPhotosByMonth,
  filterGroupsByMonths,
  PHOTO_ROWS,
  photoDisplayLimit,
  collapsePhotos,
};
