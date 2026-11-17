'use strict';

// 首页 / 收藏页共用的筛选面板装配（F46）：六组顺序、选项、激活态、品种 sentinel。
const test = require('node:test');
const assert = require('node:assert');

global.wx = {
  getStorageSync: () => '',
  getAppBaseInfo: () => ({ language: 'zh_CN' }),
  getSystemInfoSync: () => ({ language: 'zh_CN' }),
  setStorageSync: () => {},
};

const { buildFilterGroups } = require('../../../miniprogram/utils/filter-panel');
const filter = require('../../../miniprogram/utils/filter');

test('面板固定六组，顺序与 filter.GROUPS 一致', () => {
  const groups = buildFilterGroups(filter.emptyFilters());
  assert.deepEqual(groups.map((g) => g.key), ['sex', 'breed', 'neutered', 'adopted', 'missing', 'catStar']);
  assert.deepEqual(groups.map((g) => g.key), filter.GROUPS);
  assert.deepEqual(
    groups.map((g) => g.title),
    ['性别', '品种', '绝育', '领养', '失踪', '返回喵星']
  );
});

test('失踪 / 返回喵星选项为 已/未，激活态跟随 filters', () => {
  const filters = filter.emptyFilters();
  filters.missing = ['yes'];
  filters.catStar = ['no'];
  const groups = buildFilterGroups(filters);
  const missing = groups.find((g) => g.key === 'missing');
  const catStar = groups.find((g) => g.key === 'catStar');

  assert.deepEqual(missing.options.map((o) => o.label), ['已', '未']);
  assert.deepEqual(missing.options.map((o) => o.value), ['yes', 'no']);
  assert.deepEqual(missing.options.map((o) => o.active), [true, false]);
  assert.deepEqual(catStar.options.map((o) => o.active), [false, true]);
});

test('品种组仍按大类分组，未知用 sentinel 且可激活', () => {
  const filters = filter.emptyFilters();
  filters.breed = [filter.UNKNOWN_BREED];
  const breed = buildFilterGroups(filters).find((g) => g.key === 'breed');
  assert.ok(breed.breedGroups.length >= 3);
  const unknown = breed.breedGroups
    .reduce((all, group) => all.concat(group.options), [])
    .find((option) => option.value === filter.UNKNOWN_BREED);
  assert.ok(unknown, '必须有未知品种选项');
  assert.equal(unknown.active, true);
});
