'use strict';

// 首页与收藏页共用的列表查询纯函数（F46）：tab → 搜索 → 筛选，两页行为必须一致。
const test = require('node:test');
const assert = require('node:assert');
const list = require('../../../miniprogram/utils/cat-list');
const filter = require('../../../miniprogram/utils/filter');

const cats = [
  { _id: 'c1', name: '橘座', campus: 'xitucheng', sex: 'male', breed: 'orange', isMissing: false, isInCatStar: false },
  { _id: 'c2', name: '小灰', campus: 'shahe', sex: 'female', breed: 'lihua', isMissing: false, isInCatStar: false },
  { _id: 'c3', name: '老黄', campus: 'xitucheng', sex: 'male', breed: 'orange', isMissing: false, isInCatStar: true },
  { _id: 'c4', name: '阿黑', campus: 'shahe', sex: null, breed: null, isMissing: false, isInCatStar: true },
  { _id: 'c5', name: '失踪猫', campus: 'xitucheng', sex: 'female', breed: 'mixed', isMissing: true, isInCatStar: false },
];

function ids(result) {
  return result.map((cat) => cat._id);
}

test('inTab：校区 tab 含该校区全部猫，纪念墙只含 isInCatStar，all 全含', () => {
  assert.deepEqual(ids(cats.filter((cat) => list.inTab(cat, 'xitucheng'))), ['c1', 'c3', 'c5']);
  assert.deepEqual(ids(cats.filter((cat) => list.inTab(cat, 'shahe'))), ['c2', 'c4']);
  assert.deepEqual(ids(cats.filter((cat) => list.inTab(cat, 'memorial'))), ['c3', 'c4']);
  assert.equal(cats.filter((cat) => list.inTab(cat, 'all')).length, 5);
  assert.equal(cats.filter((cat) => list.inTab(cat)).length, 5);
});

test('applyListQuery：tab + 搜索 + 筛选叠加，且不修改入参', () => {
  const filters = filter.emptyFilters();
  filters.catStar = ['no'];
  const out = list.applyListQuery(cats, { tab: 'xitucheng', search: '猫', filters });
  assert.deepEqual(ids(out), ['c5']);

  // 搜索词前后空格不影响匹配；删空后恢复
  assert.deepEqual(ids(list.applyListQuery(cats, { tab: 'memorial', search: '  黄  ' })), ['c3']);
  assert.deepEqual(ids(list.applyListQuery(cats, { tab: 'memorial', search: '' })), ['c3', 'c4']);
  assert.equal(cats.length, 5, '入参不能被改动');
});

test('emptyTextKey：筛选 > 搜索 > 纪念墙 > 页面默认', () => {
  const empty = filter.emptyFilters();
  assert.equal(list.emptyTextKey({ tab: 'xitucheng', search: '', filters: empty }), 'list.empty');
  assert.equal(list.emptyTextKey({ tab: 'xitucheng', search: '', filters: empty, emptyKey: 'fav.empty' }), 'fav.empty');
  assert.equal(list.emptyTextKey({ tab: 'memorial', search: '', filters: empty }), 'list.memorialEmpty');
  assert.equal(list.emptyTextKey({ tab: 'memorial', search: '黄', filters: empty }), 'list.emptySearch');

  const active = filter.emptyFilters();
  active.missing = ['yes'];
  assert.equal(list.emptyTextKey({ tab: 'memorial', search: '黄', filters: active }), 'filter.empty');
});

test('applyListQuery：搜索不区分大小写（与我的提交/审核中心/用户管理一致）', () => {
  const latin = [
    { _id: 'l1', name: 'Mimi', campus: 'xitucheng' },
    { _id: 'l2', name: 'Tom', campus: 'xitucheng' },
  ];
  assert.deepEqual(ids(list.applyListQuery(latin, { tab: 'xitucheng', search: 'mimi' })), ['l1']);
  assert.deepEqual(ids(list.applyListQuery(latin, { tab: 'xitucheng', search: 'TOM' })), ['l2']);
});
