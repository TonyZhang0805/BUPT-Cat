'use strict';

// v2 用户管理搜索/角色筛选纯函数（F31/F32）。
const test = require('node:test');
const assert = require('node:assert');
const userFilter = require('../../../miniprogram/utils/user-filter');

const users = [
  { _id: 'u1', nickname: '乐乐饲养员', username: 'tonyzhang857', wechatId: 'o6zAJs5mg2CEOChsxibDjSsZGGEg', role: 'owner' },
  { _id: 'u2', nickname: '铲屎官_0002', username: 'catlover', wechatId: 'oABC123', role: 'admin' },
  { _id: 'u3', nickname: '路过同学', username: null, wechatId: 'oXYZ789', role: 'user' },
];

function ids(list) {
  return list.map((user) => user._id);
}

test('空关键字 + 全部角色 → 全部用户', () => {
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: '', role: 'all' })), ['u1', 'u2', 'u3']);
});

test('昵称关键字（中文）', () => {
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: '饲养', role: 'all' })), ['u1']);
});

test('用户名关键字不区分大小写', () => {
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: 'CATLOVER', role: 'all' })), ['u2']);
});

test('微信号（openid）关键字', () => {
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: 'oABC', role: 'all' })), ['u2']);
});

test('角色筛选 + 关键字叠加', () => {
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: 'o', role: 'user' })), ['u3']);
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: '', role: 'admin' })), ['u2']);
});

test('删字后恢复：关键字清空重新匹配全部', () => {
  const narrowed = userFilter.filterUsers(users, { keyword: 'cat', role: 'all' });
  assert.deepEqual(ids(narrowed), ['u2']);
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: 'zzz', role: 'all' })), []);
  assert.deepEqual(ids(userFilter.filterUsers(users, { keyword: '', role: 'all' })), ['u1', 'u2', 'u3']);
});

test('normalizeKeyword 去空格并转小写', () => {
  assert.equal(userFilter.normalizeKeyword('  AbC '), 'abc');
  assert.equal(userFilter.normalizeKeyword(undefined), '');
});
