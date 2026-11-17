'use strict';

// v2 客户端关系文案/类型选项（F27）：与服务端 validateTypeForSex 对齐。
// 这个 util 依赖 i18n（require wx），先 mock 再加载。
global.wx = {
  getStorageSync: () => '',
  setStorageSync: () => {},
  getAppBaseInfo: () => ({ language: 'zh_CN' }),
  getSystemInfoSync: () => ({ language: 'zh_CN' }),
};

const test = require('node:test');
const assert = require('node:assert');
const rel = require('../../../miniprogram/utils/relations');

test('公猫可选：朋友 / 爸爸 / 儿子', () => {
  assert.deepEqual(rel.typesForSex('male'), ['friend', 'father', 'son']);
});

test('母猫可选：朋友 / 妈妈 / 女儿', () => {
  assert.deepEqual(rel.typesForSex('female'), ['friend', 'mother', 'daughter']);
});

test('性别未知可选全部 6 种', () => {
  assert.deepEqual(rel.typesForSex(null), ['friend', 'mother', 'father', 'son', 'daughter', 'child']);
});

test('新建关系默认「朋友」，不默认父母（父母角色由服务端逆推）', () => {
  assert.equal(rel.defaultTypeForSex('male'), 'friend');
  assert.equal(rel.defaultTypeForSex('female'), 'friend');
  assert.equal(rel.defaultTypeForSex(null), 'friend');
});

test('关系文案走 i18n', () => {
  assert.equal(rel.relationLabel('mother'), '妈妈');
  assert.equal(rel.relationLabel('friend'), '朋友');
  assert.equal(rel.relationLabel('bogus'), '');
});

test('typeOptions 标注选中态', () => {
  const options = rel.typeOptions('female', 'mother');
  assert.deepEqual(
    options.filter((item) => item.active).map((item) => item.type),
    ['mother']
  );
});
