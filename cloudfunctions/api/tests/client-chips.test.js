'use strict';

// 回归测试：筛选 chip 的高亮必须立即跟随点击，且只有一个 active。
const test = require('node:test');
const assert = require('node:assert');
const { buildChips } = require('../../../miniprogram/utils/chips');

const DEFS = [
  { key: 'all', label: '全部类型' },
  { key: 'new', label: '添加新猫' },
  { key: 'photo', label: '添加照片' },
  { key: 'edit', label: '待审编辑' },
];

test('buildChips：按传入的 active key 立即高亮，不依赖旧 data', () => {
  const tabs = buildChips(DEFS, 'edit');
  assert.equal(tabs.length, 4);
  assert.deepEqual(
    tabs.filter((tab) => tab.active).map((tab) => tab.key),
    ['edit']
  );
  assert.equal(tabs[0].active, false);
});

test('buildChips：切换 key 后高亮跟随，一次只有一个 active', () => {
  for (const key of ['all', 'new', 'photo', 'edit']) {
    const tabs = buildChips(DEFS, key);
    assert.deepEqual(
      tabs.filter((tab) => tab.active).map((tab) => tab.key),
      [key]
    );
    assert.equal(tabs.filter((tab) => tab.active).length, 1);
  }
});

test('buildChips：非法/缺失 active 时没有高亮，但选项仍完整（不崩）', () => {
  const tabs = buildChips(DEFS, 'nope');
  assert.equal(tabs.filter((tab) => tab.active).length, 0);
  assert.equal(buildChips(null, 'all').length, 0);
  assert.equal(buildChips(DEFS, undefined).length, 4);
});
