'use strict';

// 未登录入口收紧的纯逻辑（owner 2026-11-18）：
// 「我的」页未登录时标题「登录」且隐藏 tabBar；登录页未登录时隐藏返回箭头与 tabBar。

const test = require('node:test');
const assert = require('node:assert');
const { meNavTitleKey, shouldHideTabBar, shouldShowBackOnLogin } = require('../../../miniprogram/utils/access');
const { syncTabBarVisibility } = require('../../../miniprogram/utils/tabbar');

test('meNavTitleKey：未登录显示「登录」，登录后显示「我的」', () => {
  assert.equal(meNavTitleKey(false), 'login.title');
  assert.equal(meNavTitleKey(true), 'me.title');
  assert.equal(meNavTitleKey(undefined), 'login.title');
});

test('shouldHideTabBar：未登录才隐藏 tabBar', () => {
  assert.equal(shouldHideTabBar(false), true);
  assert.equal(shouldHideTabBar(true), false);
});

test('shouldShowBackOnLogin：未登录时登录页没有返回箭头', () => {
  assert.equal(shouldShowBackOnLogin(false), false);
  assert.equal(shouldShowBackOnLogin(undefined), false);
  assert.equal(shouldShowBackOnLogin(true), true);
});

test('syncTabBarVisibility：Node 环境（无 wx）调用不抛错', () => {
  assert.doesNotThrow(() => syncTabBarVisibility(true));
  assert.doesNotThrow(() => syncTabBarVisibility(false));
});
