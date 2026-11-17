'use strict';

// v2 客户端筛选纯函数（F30）：不依赖 wx，直接 node:test。
const test = require('node:test');
const assert = require('node:assert');
const filter = require('../../../miniprogram/utils/filter');

const cats = [
  { _id: 'c1', name: '橘座', sex: 'male', breed: 'orange', isNeutered: true, isAdopted: false },
  { _id: 'c2', name: '小灰', sex: 'female', breed: 'lihua', isNeutered: true, isAdopted: false },
  { _id: 'c3', name: '奶糖', sex: null, breed: null, isNeutered: false, isAdopted: true },
  { _id: 'c4', name: '团子', sex: 'female', breed: 'mixed', isNeutered: false, isAdopted: true },
];

function ids(list) {
  return list.map((cat) => cat._id);
}

test('空筛选返回全部（且不返回原数组引用）', () => {
  const out = filter.applyFilters(cats, filter.emptyFilters());
  assert.deepEqual(ids(out), ['c1', 'c2', 'c3', 'c4']);
  assert.notStrictEqual(out, cats);
});

test('性别：未识别匹配 sex=null / 缺失', () => {
  const filters = filter.emptyFilters();
  filters.sex = ['unknown'];
  assert.deepEqual(ids(filter.applyFilters(cats, filters)), ['c3']);
});

test('品种：未知用 sentinel 匹配 null', () => {
  const filters = filter.emptyFilters();
  filters.breed = [filter.UNKNOWN_BREED];
  assert.deepEqual(ids(filter.applyFilters(cats, filters)), ['c3']);
});

test('组内多选 OR、组间 AND', () => {
  const filters = filter.emptyFilters();
  filters.sex = ['male', 'female'];
  filters.breed = ['orange', 'mixed'];
  // 性别 male/female 且 品种 orange/mixed → c1, c4
  assert.deepEqual(ids(filter.applyFilters(cats, filters)), ['c1', 'c4']);

  filters.neutered = ['yes'];
  assert.deepEqual(ids(filter.applyFilters(cats, filters)), ['c1']);
});

test('绝育/领养：yes/no 双向都支持', () => {
  const filters = filter.emptyFilters();
  filters.neutered = ['no'];
  assert.deepEqual(ids(filter.applyFilters(cats, filters)), ['c3', 'c4']);

  const adopted = filter.emptyFilters();
  adopted.adopted = ['yes'];
  assert.deepEqual(ids(filter.applyFilters(cats, adopted)), ['c3', 'c4']);
});

test('toggle 不修改原对象，重复点取消', () => {
  const original = filter.emptyFilters();
  const next = filter.toggle(original, 'sex', 'male');
  assert.deepEqual(original.sex, []);
  assert.deepEqual(next.sex, ['male']);
  const back = filter.toggle(next, 'sex', 'male');
  assert.deepEqual(back.sex, []);
});

test('selectedCount 统计所有组内的选项数', () => {
  let filters = filter.emptyFilters();
  filters = filter.toggle(filters, 'sex', 'male');
  filters = filter.toggle(filters, 'breed', 'orange');
  filters = filter.toggle(filters, 'neutered', 'yes');
  assert.equal(filter.selectedCount(filters), 3);
  assert.equal(filter.isEmpty(filters), false);
});

test('失踪 / 返回喵星：yes/no 双向都支持，且与其它组 AND 叠加', () => {
  const list = cats.concat([
    { _id: 'c5', name: '失踪猫', sex: 'female', breed: 'orange', isMissing: true, isInCatStar: false },
    { _id: 'c6', name: '喵星猫', sex: 'female', breed: 'lihua', isMissing: false, isInCatStar: true },
  ]);

  const missing = filter.emptyFilters();
  missing.missing = ['yes'];
  assert.deepEqual(ids(filter.applyFilters(list, missing)), ['c5']);

  const notMissing = filter.emptyFilters();
  notMissing.missing = ['no'];
  assert.deepEqual(ids(filter.applyFilters(list, notMissing)), ['c1', 'c2', 'c3', 'c4', 'c6']);

  const catStar = filter.emptyFilters();
  catStar.catStar = ['yes'];
  assert.deepEqual(ids(filter.applyFilters(list, catStar)), ['c6']);

  const notCatStar = filter.emptyFilters();
  notCatStar.catStar = ['no'];
  assert.deepEqual(ids(filter.applyFilters(list, notCatStar)), ['c1', 'c2', 'c3', 'c4', 'c5']);

  // 组间 AND：失踪=是 且 喵星=否 且 母 → c5
  const both = filter.emptyFilters();
  both.missing = ['yes'];
  both.catStar = ['no'];
  both.sex = ['female'];
  assert.deepEqual(ids(filter.applyFilters(list, both)), ['c5']);
});

test('selectedCount 把失踪 / 返回喵星也计入筛选红点', () => {
  let filters = filter.emptyFilters();
  filters = filter.toggle(filters, 'missing', 'yes');
  filters = filter.toggle(filters, 'catStar', 'no');
  assert.equal(filter.selectedCount(filters), 2);
  assert.equal(filter.isEmpty(filters), false);
  assert.deepEqual(filter.emptyFilters().missing, []);
  assert.deepEqual(filter.emptyFilters().catStar, []);
});
