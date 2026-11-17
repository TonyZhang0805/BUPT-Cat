'use strict';

// 数据看板（PRD §5.4）。
//
// 口径（固定）：
// - 统计基础：status=approved、deleted=false，含失踪/喵星，不含待审/驳回。
// - 现存 existing = max(0, total - missing - catStar)；领养仍算现存。
// - 绝育两套分母：全部已通过猫 / 现存（排除失踪+喵星）。
// - 领养与失踪/喵星可重叠计数。
// - 本月事件按各自时间戳，自然月起点按 UTC+8（Asia/Shanghai，无夏令时）计算。
// - 品种分布只统计非空 key 且 count>0，未知不显示。
//
// handler 必须分页取全量（limit 100 + skip），不用 aggregate（fake db 不支持）。

const { ApiError } = require('./respond');
const { fetchAll } = require('./db-util');

const CATS = 'cats';
const SCOPES = ['all', 'xitucheng', 'shahe'];
const CAMPUSES = ['xitucheng', 'shahe'];
const MONTH_OFFSET_MS = 8 * 60 * 60 * 1000;

// 时间戳字段 → 本月事件名（顺序固定，便于测试与展示）
const MONTH_EVENTS = [
  { field: 'createdAt', event: 'new' },
  { field: 'adoptedAt', event: 'adopted' },
  { field: 'neuteredAt', event: 'neutered' },
  { field: 'missingAt', event: 'missing' },
  { field: 'catStarAt', event: 'catStar' },
];

function normalizeScope(scope) {
  if (scope === undefined || scope === null || scope === '') return 'all';
  if (SCOPES.indexOf(scope) >= 0) return scope;
  throw new ApiError('VALIDATION', 'err.cat.campusInvalid');
}

// UTC+8 自然月起点（毫秒时间戳）。月初 00:00:00.000 (+08:00)。
function monthStart(now) {
  const ts = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const shifted = new Date(ts + MONTH_OFFSET_MS);
  const start = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return start - MONTH_OFFSET_MS;
}

// 百分比取整，0 分母为 0
function rate(n, d) {
  return d > 0 ? Math.round((n / d) * 100) : 0;
}

function isKnownSex(sex) {
  return sex === 'male' || sex === 'female';
}

function countBy(list, predicate) {
  let n = 0;
  for (const item of list) if (predicate(item)) n += 1;
  return n;
}

// 纯计算：cats 传入「全部已通过猫」（可含他校区，按 scope 过滤）
function computeStats(cats, options) {
  const opts = options || {};
  const scope = normalizeScope(opts.scope);
  const now = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
  const list = (cats || []).filter(
    (cat) => cat && cat.status === 'approved' && !cat.deleted && (scope === 'all' || cat.campus === scope)
  );

  const total = list.length;
  const missing = countBy(list, (cat) => cat.isMissing === true);
  const catStar = countBy(list, (cat) => cat.isInCatStar === true);
  const adopted = countBy(list, (cat) => cat.isAdopted === true);
  // PRD 固定口径：现存 = 总数 − 失踪 − 喵星；防御性 max(0)
  const existing = Math.max(0, total - missing - catStar);

  const neuteredAll = countBy(list, (cat) => cat.isNeutered === true);
  const neuteredExisting = countBy(
    list,
    (cat) => cat.isNeutered === true && cat.isMissing !== true && cat.isInCatStar !== true
  );

  const male = countBy(list, (cat) => cat.sex === 'male');
  const female = countBy(list, (cat) => cat.sex === 'female');
  const unknown = total - male - female;

  const startAt = monthStart(now);
  const month = { startAt };
  for (const { field, event } of MONTH_EVENTS) {
    month[event] = countBy(list, (cat) => {
      const ts = cat[field];
      return typeof ts === 'number' && ts >= startAt;
    });
  }

  const breedCounts = new Map();
  for (const cat of list) {
    const breed = cat.breed;
    if (typeof breed !== 'string' || !breed) continue; // 未知(null)不统计
    breedCounts.set(breed, (breedCounts.get(breed) || 0) + 1);
  }
  const breeds = [...breedCounts.entries()]
    .map(([breed, count]) => ({ breed, count }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || (a.breed < b.breed ? -1 : a.breed > b.breed ? 1 : 0));

  return {
    scope,
    total,
    existing,
    adopted,
    missing,
    catStar,
    neuter: {
      all: { n: neuteredAll, d: total, rate: rate(neuteredAll, total) },
      existing: { n: neuteredExisting, d: existing, rate: rate(neuteredExisting, existing) },
    },
    adoption: { n: adopted, d: total, rate: rate(adopted, total) },
    gender: {
      male: { n: male, pct: rate(male, total) },
      female: { n: female, pct: rate(female, total) },
      unknown: { n: unknown, pct: rate(unknown, total) },
    },
    month,
    breeds,
  };
}

// 取全量已通过猫（分页 limit 100 + skip）
async function fetchApprovedCats(db, scope) {
  const s = normalizeScope(scope);
  const where = { status: 'approved', deleted: false };
  if (s !== 'all') where.campus = s;
  return fetchAll(db, CATS, where);
}

// handler 入口：取数 + 计算
async function buildStats(db, options) {
  const opts = options || {};
  const scope = normalizeScope(opts.scope);
  const now = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
  const cats = await fetchApprovedCats(db, scope);
  return computeStats(cats, { scope, now });
}

module.exports = {
  CATS,
  SCOPES,
  CAMPUSES,
  MONTH_OFFSET_MS,
  MONTH_EVENTS,
  normalizeScope,
  monthStart,
  rate,
  isKnownSex,
  computeStats,
  fetchApprovedCats,
  buildStats,
};
