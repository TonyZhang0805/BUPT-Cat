'use strict';

// tabBar 文案刷新：Node 测试环境没有 wx，不能抛 ReferenceError
const test = require('node:test');
const assert = require('node:assert');
const { updateTabBar } = require('../../../miniprogram/utils/tabbar');

test('updateTabBar：Node 环境（无 wx）静默返回，不抛错', () => {
  assert.equal(typeof wx, 'undefined');
  assert.doesNotThrow(() => updateTabBar());
});
