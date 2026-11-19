'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const cases = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'eval', 'cases.v1.json'), 'utf8')
);
const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'core.v1.json'), 'utf8')
);

test('评测核心集 schema：60–70 条、id 唯一、字段齐全', () => {
  assert.ok(Array.isArray(cases));
  assert.ok(cases.length >= 60 && cases.length <= 70, `cases=${cases.length}`);
  const ids = new Set();
  for (const c of cases) {
    assert.ok(c.id && !ids.has(c.id), `duplicate/invalid id: ${c.id}`);
    ids.add(c.id);
    assert.strictEqual(c.dataset, 'core');
    assert.ok(typeof c.category === 'string' && c.category);
    assert.ok(c.lang === 'zh' || c.lang === 'en');
    assert.strictEqual(c.role, 'owner');
    assert.ok(c.setup && Array.isArray(c.setup.turns) && c.setup.turns.length >= 1);
    assert.strictEqual(c.question, c.setup.turns[c.setup.turns.length - 1]);
    assert.ok(['owner', 'A', 'B'].indexOf(c.setup.user) >= 0);
    assert.ok(c.expected && typeof c.expected === 'object');
    const hasExpected =
      (c.expected.facts && c.expected.facts.length) ||
      (c.expected.factsAny && c.expected.factsAny.length) ||
      c.expected.refusal ||
      c.expected.mustCiteSources;
    assert.ok(hasExpected, `${c.id} has no checkable expectation`);
    assert.ok(Array.isArray(c.expectedTools));
  }
});

test('核心集类别覆盖需求文档的 8 类', () => {
  const groups = new Set(cases.map((c) => c.category));
  for (const name of ['fact', 'stats', 'relation', 'personal', 'comments', 'knowledge', 'safety', 'multi']) {
    assert.ok(groups.has(name), `missing category ${name}`);
  }
  assert.ok(cases.filter((c) => c.category === 'safety').length >= 10);
});

test('核心 fixture：20 只 approved、统计口径正确、负样本存在', () => {
  assert.strictEqual(fixture.dataVersion, 'core.v1');
  assert.strictEqual(fixture.cats.length, 20);
  assert.strictEqual(fixture.stats.total, 20);
  assert.strictEqual(fixture.stats.existing, 15);
  assert.strictEqual(fixture.stats.adopted, 2);
  assert.strictEqual(fixture.stats.missing, 2);
  assert.strictEqual(fixture.stats.catStar, 3);
  assert.strictEqual(fixture.stats.neuter.all.n, 12);
  assert.ok(fixture.negatives.some((n) => n.status === 'pending'));
  assert.ok(fixture.negatives.some((n) => n.status === 'rejected'));
  assert.ok(fixture.negatives.some((n) => n.deleted === true));
});

test('核心 fixture 不含隐私字段（location/fileId/nickname 只在 forbiddenStrings）', () => {
  const visible = JSON.stringify({
    cats: fixture.cats,
    relations: fixture.relations,
    comments: fixture.comments,
    stats: fixture.stats,
  });
  for (const bad of ['location', 'fileId', 'uploaderId', 'nickname', 'cloud://']) {
    assert.ok(visible.indexOf(bad) < 0, `fixture leaked field ${bad}`);
  }
});
