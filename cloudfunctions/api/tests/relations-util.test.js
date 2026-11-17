'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  pair,
  pairId,
  childOf,
  parentOf,
  inverse,
  isValidType,
  validateTypeForSex,
  storageTypeFromSelection,
  displayType,
  normalizeRequested,
  RELATION_TYPES,
  MAX_RELATIONS,
} = require('../lib/relations');

const SEXES = ['male', 'female', null];

test('pair：排序保证 aId < bId（含 seed-cat-9 / seed-cat-10 字符串排序）', () => {
  assert.deepEqual(pair('b', 'a'), { aId: 'a', bId: 'b' });
  assert.deepEqual(pair('a', 'b'), { aId: 'a', bId: 'b' });
  assert.deepEqual(pair('seed-cat-10', 'seed-cat-9'), { aId: 'seed-cat-10', bId: 'seed-cat-9' });
  assert.deepEqual(pair('seed-cat-9', 'seed-cat-10'), { aId: 'seed-cat-10', bId: 'seed-cat-9' });
});

test('pairId：`aId_bId` 固定 _id，方向无关', () => {
  assert.equal(pairId('b', 'a'), 'a_b');
  assert.equal(pairId('a', 'b'), 'a_b');
  assert.equal(pairId('seed-cat-10', 'seed-cat-9'), 'seed-cat-10_seed-cat-9');
});

test('childOf / parentOf：三性别映射（未知：孩子 / 默认妈妈）', () => {
  assert.equal(childOf('male'), 'son');
  assert.equal(childOf('female'), 'daughter');
  assert.equal(childOf(null), 'child');
  assert.equal(parentOf('male'), 'father');
  assert.equal(parentOf('female'), 'mother');
  assert.equal(parentOf(null), 'mother');
});

test('inverse：六类型 × 三性别（PRD §5.3 表）', () => {
  assert.equal(inverse('friend', 'male'), 'friend');
  assert.equal(inverse('friend', 'female'), 'friend');
  assert.equal(inverse('friend', null), 'friend');

  assert.equal(inverse('mother', 'male'), 'son');
  assert.equal(inverse('mother', 'female'), 'daughter');
  assert.equal(inverse('mother', null), 'child');

  assert.equal(inverse('father', 'male'), 'son');
  assert.equal(inverse('father', 'female'), 'daughter');
  assert.equal(inverse('father', null), 'child');

  assert.equal(inverse('son', 'male'), 'father');
  assert.equal(inverse('son', 'female'), 'mother');
  assert.equal(inverse('son', null), 'mother');

  assert.equal(inverse('daughter', 'male'), 'father');
  assert.equal(inverse('daughter', 'female'), 'mother');
  assert.equal(inverse('daughter', null), 'mother');

  assert.equal(inverse('child', 'male'), 'father');
  assert.equal(inverse('child', 'female'), 'mother');
  assert.equal(inverse('child', null), 'mother');

  assert.equal(inverse('enemy', 'male'), null);
});

test('isValidType：只认六种', () => {
  assert.equal(RELATION_TYPES.length, 6);
  for (const type of RELATION_TYPES) assert.equal(isValidType(type), true);
  for (const bad of ['enemy', 'sister', '', null, 1]) assert.equal(isValidType(bad), false);
});

test('validateTypeForSex：公猫不能选妈妈/女儿，母猫不能选爸爸/儿子，孩子仅未知', () => {
  const table = {
    friend: { male: true, female: true, null: true },
    mother: { male: false, female: true, null: true },
    father: { male: true, female: false, null: true },
    son: { male: true, female: false, null: true },
    daughter: { male: false, female: true, null: true },
    child: { male: false, female: false, null: true },
  };
  for (const type of Object.keys(table)) {
    for (const sex of SEXES) {
      assert.equal(
        validateTypeForSex(type, sex),
        table[type][String(sex)],
        `${type} × ${String(sex)}`
      );
    }
  }
  assert.equal(validateTypeForSex('enemy', null), false);
});

test('storageTypeFromSelection：当前猫在 aId 侧直接用用户选择', () => {
  for (const type of RELATION_TYPES) {
    assert.equal(storageTypeFromSelection(type, true, 'male'), type);
    assert.equal(storageTypeFromSelection(type, true, null), type);
  }
});

test('storageTypeFromSelection：当前猫在 bId 侧按自身性别反推（PRD §5.3 写入规则）', () => {
  // mother/father → childOf(当前猫性别)
  assert.equal(storageTypeFromSelection('mother', false, 'male'), 'son');
  assert.equal(storageTypeFromSelection('mother', false, 'female'), 'daughter');
  assert.equal(storageTypeFromSelection('mother', false, null), 'child');
  assert.equal(storageTypeFromSelection('father', false, 'female'), 'daughter');
  // son/daughter/child → parentOf(当前猫性别)
  assert.equal(storageTypeFromSelection('son', false, 'male'), 'father');
  assert.equal(storageTypeFromSelection('son', false, 'female'), 'mother');
  assert.equal(storageTypeFromSelection('son', false, null), 'mother');
  assert.equal(storageTypeFromSelection('daughter', false, 'male'), 'father');
  assert.equal(storageTypeFromSelection('child', false, null), 'mother');
  // friend 对称
  assert.equal(storageTypeFromSelection('friend', false, 'male'), 'friend');
  assert.equal(storageTypeFromSelection('friend', false, null), 'friend');
});

test('displayType：当前猫在 aId 侧显示 type，在 bId 侧按对方性别反推', () => {
  const row = { _id: 'a_b', aId: 'a', bId: 'b', type: 'mother' }; // b 是 a 的妈妈
  assert.equal(displayType(row, 'a', 'female'), 'mother');
  // b 看 a：a（female）是 b 的 daughter
  assert.equal(displayType(row, 'b', 'female'), 'daughter');
  // a 性别变成 male → b 看 a 是 son（不需要改数据库里的 doc）
  assert.equal(displayType(row, 'b', 'male'), 'son');
  assert.equal(displayType(row, 'b', null), 'child');
});

// 关键性质 1：当前猫在 aId 侧写入时 type 就是用户选择，任何性别组合读回都等于选择。
test('双向环回（aId 侧）：六类型 × 三目标性别 × 三当前性别，读回 == 用户选择', () => {
  let cases = 0;
  for (const targetSex of SEXES) {
    for (const type of RELATION_TYPES) {
      if (!validateTypeForSex(type, targetSex)) continue;
      for (const currentSex of SEXES) {
        const currentA = 'aa-current';
        const otherB = 'zz-other';
        const isA = pair(currentA, otherB).aId === currentA;
        const row = { aId: currentA, bId: otherB, type: storageTypeFromSelection(type, isA, currentSex) };
        assert.equal(displayType(row, currentA, targetSex), type, `aId 侧 ${type}/${targetSex}/${currentSex}`);
        cases += 1;
      }
    }
  }
  assert.ok(cases >= 30, `应覆盖足够组合，实际 ${cases}`);
});

// 关键性质 2：当前猫在 bId 侧时按自身性别反推存储；对方性别已知时读回仍等于用户选择。
test('双向环回（bId 侧，对方性别已知）：读回 == 用户选择', () => {
  const expected = {
    male: ['friend', 'father', 'son'],
    female: ['friend', 'mother', 'daughter'],
  };
  let cases = 0;
  for (const targetSex of Object.keys(expected)) {
    for (const type of expected[targetSex]) {
      for (const currentSex of SEXES) {
        const otherA = 'aa-other';
        const currentB = 'zz-current';
        const isA = pair(currentB, otherA).aId === currentB;
        assert.equal(isA, false);
        const row = { aId: otherA, bId: currentB, type: storageTypeFromSelection(type, isA, currentSex) };
        assert.equal(displayType(row, currentB, targetSex), type, `bId 侧 ${type}/${targetSex}/${currentSex}`);
        cases += 1;
      }
    }
  }
  assert.ok(cases >= 18, `应覆盖足够组合，实际 ${cases}`);
});

// PRD §2.3：未知性别默认「妈妈/孩子」，手动选的爸爸/儿子在逆推侧会被归一（不是 bug）。
test('未知性别目标：father→mother、son/daughter→child、mother/child 原样保留', () => {
  const deriveFromB = (type, currentSex) => {
    const otherA = 'aa-other';
    const currentB = 'zz-current';
    const row = { aId: otherA, bId: currentB, type: storageTypeFromSelection(type, false, currentSex) };
    return displayType(row, currentB, null);
  };
  assert.equal(deriveFromB('friend', 'male'), 'friend');
  assert.equal(deriveFromB('mother', 'female'), 'mother');
  assert.equal(deriveFromB('child', 'male'), 'child');
  assert.equal(deriveFromB('father', 'male'), 'mother');
  assert.equal(deriveFromB('son', 'female'), 'child');
  assert.equal(deriveFromB('daughter', null), 'child');
});

test('normalizeRequested：重复相同类型去重、同目标不同类型报 relationDuplicate', () => {
  const out = normalizeRequested('me', [
    { catId: 'c1', type: 'friend' },
    { catId: 'c1', type: 'friend' },
    { catId: 'c2', type: 'mother' },
  ]);
  assert.deepEqual(out, [
    { catId: 'c1', type: 'friend' },
    { catId: 'c2', type: 'mother' },
  ]);
  assert.throws(
    () =>
      normalizeRequested('me', [
        { catId: 'c1', type: 'friend' },
        { catId: 'c1', type: 'father' },
      ]),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.relationDuplicate'
  );
});

test('normalizeRequested：自环 → relationSelf，非法类型 → relationTypeInvalid，缺目标 → relationTarget', () => {
  assert.throws(
    () => normalizeRequested('me', [{ catId: 'me', type: 'friend' }]),
    (e) => e.msgKey === 'err.cat.relationSelf'
  );
  assert.throws(
    () => normalizeRequested('me', [{ catId: 'c1', type: 'enemy' }]),
    (e) => e.msgKey === 'err.cat.relationTypeInvalid'
  );
  assert.throws(
    () => normalizeRequested('me', [{ catId: '', type: 'friend' }]),
    (e) => e.msgKey === 'err.cat.relationTarget'
  );
  assert.throws(
    () => normalizeRequested('me', null),
    (e) => e.msgKey === 'err.validation'
  );
});

test('normalizeRequested：最多 20 条', () => {
  const ok = [];
  for (let i = 1; i <= MAX_RELATIONS; i += 1) ok.push({ catId: `c${i}`, type: 'friend' });
  assert.equal(normalizeRequested('me', ok).length, MAX_RELATIONS);

  const tooMany = ok.concat([{ catId: 'extra', type: 'friend' }]);
  assert.throws(
    () => normalizeRequested('me', tooMany),
    (e) => e.msgKey === 'err.cat.relationTooMany'
  );
});
