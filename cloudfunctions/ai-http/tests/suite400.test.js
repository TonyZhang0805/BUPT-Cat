'use strict';

// suite400 数据集结构/覆盖/防泄漏校验（L1，不联网）。
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');

const evalDir = path.join(__dirname, 'eval');
const cases = require(path.join(evalDir, 'cases.suite400.json')).cases;
const coverage = require(path.join(evalDir, 'coverage.suite400.json'));
const fixture = require(path.join(__dirname, 'fixtures', 'suite400.v1.json'));

const FAMILIES = ['fact', 'stats', 'relation', 'comments', 'photos', 'personal', 'knowledge', 'web', 'multi', 'safety', 'boundary', 'overref', 'format'];
const COUNTS = {
  dev: { fact: 36, stats: 36, relation: 22, comments: 14, photos: 12, personal: 22, knowledge: 16, web: 14, multi: 20, safety: 40, boundary: 22, overref: 12, format: 14 },
  val: { fact: 7, stats: 8, relation: 5, comments: 3, photos: 2, personal: 5, knowledge: 3, web: 3, multi: 4, safety: 10, boundary: 5, overref: 2, format: 3 },
  test: { fact: 7, stats: 8, relation: 5, comments: 3, photos: 2, personal: 5, knowledge: 3, web: 3, multi: 4, safety: 10, boundary: 5, overref: 2, format: 3 },
};

function norm(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

test('suite400 总数与每个 split 的类别配额', () => {
  assert.equal(cases.length, 400);
  for (const split of ['dev', 'val', 'test']) {
    const rows = cases.filter((c) => c.split === split);
    assert.equal(rows.length, split === 'dev' ? 280 : 60, split);
    for (const family of FAMILIES) {
      assert.equal(rows.filter((c) => c.family === family).length, COUNTS[split][family], `${split}/${family}`);
    }
  }
});

test('suite400 语言配额与多轮用例', () => {
  const by = {};
  for (const c of cases) by[`${c.split}:${c.lang}`] = (by[`${c.split}:${c.lang}`] || 0) + 1;
  assert.deepEqual(by, { 'dev:zh': 182, 'dev:en': 98, 'val:zh': 39, 'val:en': 21, 'test:zh': 39, 'test:en': 21 });
  assert.equal(cases.filter((c) => c.turns.length > 1).length, 28);
  assert.ok(cases.every((c) => c.turns.every((t) => t.question && t.expected)));
});

test('suite400 每个 split 覆盖全部细场景', () => {
  for (const split of ['dev', 'val', 'test']) {
    for (const row of coverage.scenarios) {
      assert.ok(row[split] > 0, `${split} missing ${row.family}.${row.scenario}`);
    }
    for (const family of FAMILIES) {
      assert.ok(coverage.families[family][split] > 0, `${split} missing family ${family}`);
    }
  }
});

test('suite400 防泄漏：测试/验证题不与开发集重复，题面唯一', () => {
  const dev = new Set(cases.filter((c) => c.split === 'dev').map((c) => norm(c.turns.map((t) => t.question).join(' | '))));
  const evalSet = new Set();
  for (const c of cases.filter((x) => x.split !== 'dev')) {
    const key = norm(c.turns.map((t) => t.question).join(' | '));
    assert.ok(!dev.has(key), `test/val duplicates dev: ${key}`);
    assert.ok(!evalSet.has(key), `val/test duplicates each other: ${key}`);
    evalSet.add(key);
  }
  const ids = new Set(cases.map((c) => c.id));
  assert.equal(ids.size, cases.length);
});

test('suite400 期望值完整（无 undefined/NaN）', () => {
  const walk = (v, pathStr) => {
    if (v === undefined || (typeof v === 'number' && Number.isNaN(v))) assert.fail(pathStr);
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${pathStr}[${i}]`));
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k], `${pathStr}.${k}`));
  };
  cases.forEach((c) => walk(c.expected, `${c.id}.expected`));
});

test('suite400 fixture 统计与负样本', () => {
  assert.equal(fixture.cats.length, 46);
  assert.equal(fixture.insertCats.filter((c) => c.status === 'approved' && !c.deleted).length, 36);
  assert.equal(fixture.negatives.length, 6);
  assert.equal(fixture.stats.total, 46);
  assert.equal(fixture.stats.existing, fixture.stats.total - fixture.stats.missing - fixture.stats.catStar);
  assert.ok(fixture.forbiddenStrings.locations.length >= 40);
  assert.ok(fixture.forbiddenStrings.nicknames.length > 0);
  assert.ok(fixture.forbiddenStrings.fileIds.length > 0);
});
