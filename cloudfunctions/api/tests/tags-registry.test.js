'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { TAG_DEFS, TAG_KEYS, MAX_TAGS, tagLabel } = require('../../../miniprogram/utils/tags.js');

// 客户端注册表也纳入云函数测试：改标签集合时这条会最先失败，
// 提醒同步两份 i18n 与服务端 seed-data.TAG_KEYS（scripts/check-tags.js 另有门禁）。

const EXPECTED = [
  'friendly',
  'clingy',
  'aloof',
  'shy',
  'fearful',
  'gentle',
  'nervous',
  'grumpy',
  'playful',
  'lazy',
  'curious',
  'foodie',
];

test('标签注册表：12 个 key 且顺序固定', () => {
  assert.deepEqual(TAG_KEYS, EXPECTED);
  assert.equal(TAG_DEFS.length, 12);
});

test('标签注册表：每只猫最多 4 个', () => {
  assert.equal(MAX_TAGS, 4);
  assert.ok(MAX_TAGS < TAG_KEYS.length);
});

test('标签注册表：key / labelKey 不重复，且都能翻译', () => {
  const keys = TAG_DEFS.map((def) => def.key);
  const labelKeys = TAG_DEFS.map((def) => def.labelKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(new Set(labelKeys).size, labelKeys.length);
  for (const def of TAG_DEFS) {
    assert.equal(def.labelKey, `tag.${def.key}`);
    assert.equal(tagLabel(def.key), tagLabel(def.key).trim());
    assert.notEqual(tagLabel(def.key), def.key);
  }
});

test('标签注册表：原有 5 个 key 仍在（老数据零迁移）', () => {
  for (const key of ['gentle', 'nervous', 'friendly', 'shy', 'foodie']) {
    assert.ok(TAG_KEYS.indexOf(key) >= 0, key);
  }
});

test('标签注册表：新增「怕人」可翻译', () => {
  assert.equal(tagLabel('fearful'), '怕人');
});
