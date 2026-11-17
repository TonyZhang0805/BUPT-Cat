'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { BREED_GROUPS, BREED_KEYS, isValidBreed, normalizeBreed } = require('../lib/breeds');

test('品种清单 40 项：14 田园 + 24 常见 + 1 混血 + 1 未知(null)', () => {
  // PRD §2.1：40 项；未知存 null，不占 key，所以 key 共 39 个
  assert.equal(BREED_KEYS.length, 39);
  const byGroup = {};
  for (const group of BREED_GROUPS) byGroup[group.key] = group.breeds.length;
  assert.deepEqual(byGroup, { farm: 14, pedigree: 24, mixed: 1 });
});

test('BREED_KEYS 无重复，且与分组扁平结果一致', () => {
  assert.equal(new Set(BREED_KEYS).size, BREED_KEYS.length);
  const flat = BREED_GROUPS.reduce((acc, group) => acc.concat(group.breeds), []);
  assert.deepEqual(BREED_KEYS, flat);
});

test('PRD 表里的关键 key 都在：狸花/橘猫/三花/英短·蓝猫/布偶/混血', () => {
  for (const key of ['lihua', 'orange', 'calico', 'british_blue', 'ragdoll', 'mixed']) {
    assert.ok(BREED_KEYS.includes(key), `缺少 key: ${key}`);
  }
});

test('isValidBreed：null（未知）与全部注册 key 合法', () => {
  assert.equal(isValidBreed(null), true);
  for (const key of BREED_KEYS) assert.equal(isValidBreed(key), true, `${key} 应合法`);
});

test('isValidBreed：未知 key / 非字符串 / undefined 都非法', () => {
  assert.equal(isValidBreed('unicorn'), false);
  assert.equal(isValidBreed('LI_HUA'), false);
  assert.equal(isValidBreed(''), false);
  assert.equal(isValidBreed(undefined), false);
  assert.equal(isValidBreed(123), false);
  assert.equal(isValidBreed({}), false);
});

test('normalizeBreed：非法与未知归一成 null（未知不展示）', () => {
  assert.equal(normalizeBreed('mixed'), 'mixed');
  assert.equal(normalizeBreed(null), null);
  assert.equal(normalizeBreed('nope'), null);
  assert.equal(normalizeBreed(undefined), null);
});
