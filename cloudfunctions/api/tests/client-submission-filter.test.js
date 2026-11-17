'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  filterSubmissions,
  isFiltering,
  normalizeKeyword,
} = require('../../../miniprogram/utils/submission-filter');

const items = [
  { type: 'new', status: 'pending', catId: 'c1', catName: '小茂', submitterId: 'u1', submitterName: '用户一' },
  { type: 'photo', status: 'pending', catId: 'c2', catName: '三花', submitterId: 'u2', submitterName: '用户二' },
  { type: 'edit', status: 'pending', catId: 'c1', catName: '小茂', submitterId: 'u1', submitterName: '用户一' },
  { type: 'new', status: 'approved', catId: 'c3', catName: '萨拉赫', submitterId: 'u3', submitterName: '用户三' },
  { type: 'new', status: 'rejected', catId: 'c4', catName: '团子', submitterId: 'u1', submitterName: '用户一' },
];

test('filterSubmissions：关键字匹配猫名/提交者，且忽略大小写', () => {
  assert.deepEqual(
    filterSubmissions(items, { keyword: '小茂' }).map((item) => item.catId),
    ['c1', 'c1']
  );
  assert.deepEqual(
    filterSubmissions(items, { keyword: '用户一' }).map((item) => item.type),
    ['new', 'edit', 'new']
  );
  assert.equal(normalizeKeyword('  ABC '), 'abc');
});

test('filterSubmissions：类型/状态/用户维度叠加（维度内单选）', () => {
  assert.deepEqual(
    filterSubmissions(items, { type: 'photo' }).map((item) => item.catId),
    ['c2']
  );
  assert.deepEqual(
    filterSubmissions(items, { status: 'pending', submitterId: 'u1' }).map((item) => item.type),
    ['new', 'edit']
  );
  assert.deepEqual(
    filterSubmissions(items, { keyword: '小茂', type: 'edit', status: 'pending' }).map((item) => item.type),
    ['edit']
  );
  assert.equal(filterSubmissions(items, {}).length, 5);
});

test('filterSubmissions：空结果与 isFiltering', () => {
  assert.deepEqual(filterSubmissions(items, { keyword: '不存在' }), []);
  assert.equal(isFiltering({}), false);
  assert.equal(isFiltering({ type: 'all', status: 'all' }), false);
  assert.equal(isFiltering({ type: 'new' }), true);
  assert.equal(isFiltering({ keyword: 'x' }), true);
});

test('我的提交状态筛选：照片提交的「已审核」只匹配 reviewed，不会被已通过/已驳回错误命中', () => {
  const filter = require('../../../miniprogram/utils/submission-filter');
  const items = [
    { type: 'photo', status: 'pending', catName: 'A', submitterName: 'u' },
    { type: 'photo', status: 'reviewed', catName: 'B', submitterName: 'u' },
    { type: 'new', status: 'approved', catName: 'C', submitterName: 'u' },
    { type: 'new', status: 'rejected', catName: 'D', submitterName: 'u' },
  ];
  const names = (opts) => filter.filterSubmissions(items, opts).map((item) => item.catName);
  assert.deepEqual(names({ status: 'reviewed' }), ['B']);
  assert.deepEqual(names({ status: 'pending' }), ['A']);
  assert.deepEqual(names({ status: 'approved' }), ['C']);
  assert.deepEqual(names({ status: 'rejected' }), ['D']);
  assert.deepEqual(names({ type: 'photo', status: 'reviewed' }), ['B']);
});

test('filterSubmissions：submitterId=unknown 能筛到没有提交人 id 的历史条目', () => {
  const items = [
    { type: 'photo', catName: 'A', submitterName: '' },
    { type: 'new', catName: 'B', submitterId: 'u1' },
  ];
  const out = filterSubmissions(items, { submitterId: 'unknown' });
  assert.deepEqual(out.map((item) => item.catName), ['A']);
});
