'use strict';

// 照片墙批量删除的客户端选择纯逻辑（v2.10）：
// 勾选/取消、全选/取消全选（只作用于当前展示的照片）、已选状态判断。

const test = require('node:test');
const assert = require('node:assert');
const { isSelected, toggleSelection, setAllSelection, allSelected } = require('../../../miniprogram/utils/photo-select');

test('toggleSelection：点一下选中、再点取消；不修改原数组', () => {
  const origin = [];
  const one = toggleSelection(origin, 'p1');
  assert.deepEqual(one, ['p1']);
  assert.deepEqual(origin, [], '纯函数不能改原数组');
  assert.deepEqual(toggleSelection(one, 'p2'), ['p1', 'p2']);
  assert.deepEqual(toggleSelection(['p1', 'p2'], 'p1'), ['p2']);
});

test('toggleSelection：非法 id / 非数组入参安全返回', () => {
  assert.deepEqual(toggleSelection(null, 'p1'), ['p1']);
  assert.deepEqual(toggleSelection(['p1'], ''), ['p1']);
  assert.deepEqual(toggleSelection(['p1'], 123), ['p1']);
});

test('setAllSelection：全选并入当前已选；取消全选只移除当前展示的', () => {
  assert.deepEqual(setAllSelection(['p1'], ['p2', 'p3'], true), ['p1', 'p2', 'p3']);
  assert.deepEqual(setAllSelection(['p1', 'p2', 'p3'], ['p2', 'p3'], false), ['p1']);
  assert.deepEqual(setAllSelection([], ['p1', 'p1', 'p2'], true), ['p1', 'p2'], '同一 id 只加一次');
});

test('allSelected：空列表/部分选中为 false，全部选中才 true', () => {
  assert.equal(allSelected([], []), false);
  assert.equal(allSelected(['p1', 'p2'], ['p1']), false);
  assert.equal(allSelected(['p1', 'p2'], ['p1', 'p2']), true);
  assert.equal(allSelected(['p1', 'p2'], ['p1', 'p2', 'p3']), true, '多选其它月份照片不影响当前展示全选态');
});

test('isSelected：查找已选照片', () => {
  assert.equal(isSelected(['p1'], 'p1'), true);
  assert.equal(isSelected(['p1'], 'p2'), false);
  assert.equal(isSelected(null, 'p1'), false);
});
