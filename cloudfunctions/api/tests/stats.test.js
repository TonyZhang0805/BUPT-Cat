'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const {
  monthStart,
  computeStats,
  rate,
  normalizeScope,
  buildStats,
  MONTH_OFFSET_MS,
} = require('../lib/stats');
const { getStats } = require('../handlers/stats');

const NOV_17_2026 = Date.UTC(2026, 10, 17, 2, 0, 0); // 2026-11-17 10:00 +08:00
const NOV_START = Date.UTC(2026, 9, 31, 16, 0, 0); // 2026-11-01 00:00 +08:00
const OCT_START = Date.UTC(2026, 8, 30, 16, 0, 0); // 2026-10-01 00:00 +08:00

function cat(id, extra) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    breed: null,
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    createdAt: NOV_START + 1000,
    ...extra,
  };
}

// 5 只基础数据：1 失踪、1 喵星、1 领养、3 绝育（其中 1 只是喵星）
function sampleCats() {
  return [
    cat('c1', { sex: 'male', isNeutered: true, neuteredAt: NOV_START + 5000, breed: 'orange' }),
    cat('c2', { sex: 'female', isNeutered: true, isAdopted: true, adoptedAt: NOV_START + 6000, neuteredAt: NOV_START + 7000, breed: 'orange' }),
    cat('c3', { sex: 'male', isMissing: true, missingAt: NOV_START + 8000 }),
    cat('c4', { sex: 'female', isNeutered: true, isInCatStar: true, catStarAt: OCT_START + 1000, neuteredAt: OCT_START + 2000, breed: 'lihua' }),
    cat('c5', { sex: null, breed: 'mixed', createdAt: OCT_START + 3000 }),
  ];
}

test('monthStart：按 UTC+8 自然月，返回月初 00:00 (+08:00)', () => {
  assert.equal(monthStart(NOV_17_2026), NOV_START);
  assert.equal(monthStart(NOV_START), NOV_START, '月初第一毫秒仍属本月');
  assert.equal(monthStart(NOV_START - 1), OCT_START, '月初前一毫秒属上个月');
  // 月末 23:59:59.999 (+08:00) 仍属本月
  assert.equal(monthStart(NOV_START + 30 * 24 * 60 * 60 * 1000 - 1), NOV_START);
  // 跨年：2027-01-01 00:00 +08:00
  const jan2027 = Date.UTC(2026, 11, 31, 16, 0, 0);
  assert.equal(monthStart(jan2027), jan2027);
  const dec2026 = Date.UTC(2026, 10, 30, 16, 0, 0); // 2026-12-01 00:00 +08
  assert.equal(monthStart(jan2027 - 1), dec2026, '2026-12-31 23:59:59 +08 属于 12 月');
  // 偏移常量：UTC+8
  assert.equal(MONTH_OFFSET_MS, 8 * 60 * 60 * 1000);
});

test('rate：四舍五入，0 分母为 0', () => {
  assert.equal(rate(0, 0), 0);
  assert.equal(rate(0, 10), 0);
  assert.equal(rate(1, 3), 33);
  assert.equal(rate(2, 3), 67);
  assert.equal(rate(10, 10), 100);
});

test('computeStats：概览总数 / 现存 / 领养 / 失踪 / 喵星', () => {
  const stats = computeStats(sampleCats(), { now: NOV_17_2026 });
  assert.equal(stats.scope, 'all');
  assert.equal(stats.total, 5);
  assert.equal(stats.missing, 1);
  assert.equal(stats.catStar, 1);
  assert.equal(stats.adopted, 1);
  // 现存 = 总数 − 失踪 − 喵星；领养仍算现存
  assert.equal(stats.existing, 3);
});

test('computeStats：绝育两套分母（全部 / 现存排除失踪+喵星）', () => {
  const stats = computeStats(sampleCats(), { now: NOV_17_2026 });
  assert.deepEqual(stats.neuter.all, { n: 3, d: 5, rate: 60 });
  // c4 已绝育但在喵星 → 不进现存分子；c3 失踪未绝育
  assert.deepEqual(stats.neuter.existing, { n: 2, d: 3, rate: 67 });
  assert.deepEqual(stats.adoption, { n: 1, d: 5, rate: 20 });
});

test('computeStats：性别比例 公/母/未知（数量 + 占比，全部已通过）', () => {
  const stats = computeStats(sampleCats(), { now: NOV_17_2026 });
  assert.deepEqual(stats.gender, {
    male: { n: 2, pct: 40 },
    female: { n: 2, pct: 40 },
    unknown: { n: 1, pct: 20 },
  });
});

test('computeStats：本月事件按各自时间戳 + UTC+8 月界', () => {
  const stats = computeStats(sampleCats(), { now: NOV_17_2026 });
  assert.equal(stats.month.startAt, NOV_START);
  assert.equal(stats.month.new, 4, 'c1–c4 本月创建，c5 上月');
  assert.equal(stats.month.adopted, 1);
  assert.equal(stats.month.neutered, 2, 'c4 的绝育时间在上月，不计入本月');
  assert.equal(stats.month.missing, 1);
  assert.equal(stats.month.catStar, 0, 'c4 喵星时间在上月');
});

test('computeStats：本月边界——月初前一毫秒不算本月，月初第一毫秒算', () => {
  const cats = [
    cat('edge-before', { createdAt: NOV_START - 1 }),
    cat('edge-at', { createdAt: NOV_START }),
  ];
  const stats = computeStats(cats, { now: NOV_17_2026 });
  assert.equal(stats.month.new, 1);
  // 缺失时间戳的旧数据不计入本月
  const stats2 = computeStats([cat('legacy')], { now: NOV_17_2026 });
  assert.equal(stats2.month.adopted, 0);
  assert.equal(stats2.month.neutered, 0);
});

test('computeStats：品种分布只统计非空 key，按数量降序', () => {
  const stats = computeStats(sampleCats(), { now: NOV_17_2026 });
  assert.deepEqual(stats.breeds, [
    { breed: 'orange', count: 2 },
    { breed: 'lihua', count: 1 },
    { breed: 'mixed', count: 1 },
  ]);
});

test('computeStats：scope 过滤校区；非 approved / 已删不统计', () => {
  const cats = sampleCats().concat([
    cat('shahe-1', { campus: 'shahe', sex: 'female' }),
    cat('pending-1', { status: 'pending' }),
    cat('deleted-1', { deleted: true }),
  ]);
  const all = computeStats(cats, { now: NOV_17_2026 });
  assert.equal(all.total, 6, '待审/已删被排除');
  const shahe = computeStats(cats, { now: NOV_17_2026, scope: 'shahe' });
  assert.equal(shahe.total, 1);
  assert.equal(shahe.gender.female.n, 1);
  assert.equal(shahe.gender.female.pct, 100);
  const xitucheng = computeStats(cats, { now: NOV_17_2026, scope: 'xitucheng' });
  assert.equal(xitucheng.total, 5);
});

test('computeStats：空库全 0（0 分母不出现 NaN）', () => {
  const stats = computeStats([], { now: NOV_17_2026 });
  assert.equal(stats.total, 0);
  assert.equal(stats.existing, 0);
  assert.deepEqual(stats.neuter.all, { n: 0, d: 0, rate: 0 });
  assert.deepEqual(stats.neuter.existing, { n: 0, d: 0, rate: 0 });
  assert.deepEqual(stats.adoption, { n: 0, d: 0, rate: 0 });
  assert.deepEqual(stats.gender.male, { n: 0, pct: 0 });
  assert.deepEqual(stats.breeds, []);
});

test('normalizeScope：默认 all，非法值报 campusInvalid', () => {
  assert.equal(normalizeScope(undefined), 'all');
  assert.equal(normalizeScope(''), 'all');
  assert.equal(normalizeScope('shahe'), 'shahe');
  assert.throws(
    () => normalizeScope('beijing'),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.campusInvalid'
  );
});

// 250 条（>100）验证分页取全量：limit 100 + skip
function bulkCats(n) {
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    rows.push(
      cat(`bulk-${i}`, {
        campus: i % 2 === 0 ? 'xitucheng' : 'shahe',
        sex: i % 3 === 0 ? null : i % 3 === 1 ? 'male' : 'female',
        isNeutered: i % 4 === 0,
        breed: i % 5 === 0 ? 'orange' : null,
      })
    );
  }
  return rows;
}

test('buildStats：分页取全量（limit 100 + skip），不是只看第一页', async () => {
  const db = createFakeDb({ cats: bulkCats(250).concat([cat('pending-1', { status: 'pending' })]) });
  const stats = await buildStats(db, { scope: 'all', now: NOV_17_2026 });
  assert.equal(stats.total, 250);
  assert.equal(stats.existing, 250);
  const pages = db.state.queries.filter((q) => q.name === 'cats');
  assert.ok(pages.length >= 3, `应至少取 3 页，实际 ${pages.length}`);
  assert.deepEqual(pages.map((q) => q.skip).slice(0, 3), [0, 100, 200]);
  assert.equal(pages[0].limit, 100);
});

test('getStats handler：默认 scope=all，支持校区过滤，非法 campus 报 VALIDATION', async () => {
  const db = createFakeDb({
    cats: sampleCats().concat([cat('shahe-1', { campus: 'shahe' })]),
  });
  const all = await getStats({ db, payload: {} });
  assert.equal(all.scope, 'all');
  assert.equal(all.total, 6);

  const shahe = await getStats({ db, payload: { campus: 'shahe' } });
  assert.equal(shahe.scope, 'shahe');
  assert.equal(shahe.total, 1);

  await assert.rejects(
    () => getStats({ db, payload: { campus: 'beijing' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.campusInvalid'
  );
});

test('getStats handler：公开只读，无 user 也能返回（不需要登录）', async () => {
  const db = createFakeDb({ cats: sampleCats() });
  const stats = await getStats({ db, payload: {} }); // 故意不传 user
  assert.equal(stats.total, 5);
});
