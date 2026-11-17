'use strict';

// 客户端照片月份纯函数（F49/F50）：分组、月份文案、筛选。
const test = require('node:test');
const assert = require('node:assert');

global.wx = {
  getStorageSync: () => '',
  getAppBaseInfo: () => ({ language: 'zh_CN' }),
  getSystemInfoSync: () => ({ language: 'zh_CN' }),
  setStorageSync: () => {},
};

const {
  currentMonth,
  isValidMonth,
  photoMonth,
  monthLabel,
  groupPhotosByMonth,
  filterGroupsByMonths,
  collapsePhotos,
  photoDisplayLimit,
} = require('../../../miniprogram/utils/photo-month');

const NOV_17 = Date.UTC(2026, 10, 17, 4, 0, 0);

test('currentMonth / isValidMonth：UTC+8 边界与格式', () => {
  assert.equal(currentMonth(NOV_17), '2026-11');
  assert.equal(currentMonth(Date.UTC(2026, 9, 31, 16)), '2026-11');
  assert.equal(isValidMonth('2026-11'), true);
  assert.equal(isValidMonth('2026-13'), false);
  assert.equal(isValidMonth(null), false);
});

test('photoMonth：缺字段/非法值兜底本月', () => {
  assert.equal(photoMonth({ takenMonth: '2024-06' }, NOV_17), '2024-06');
  assert.equal(photoMonth({}, NOV_17), '2026-11');
  assert.equal(photoMonth({ takenMonth: 'bad' }, NOV_17), '2026-11');
});

test('monthLabel：中文年月文案；非法月份兜底本月', () => {
  assert.equal(monthLabel('2026-11', NOV_17), '2026年11月');
  assert.equal(monthLabel('2024-06', NOV_17), '2024年6月');
  assert.equal(monthLabel('bad', NOV_17), '2026年11月');
});

test('groupPhotosByMonth：月份倒序，月内保持输入顺序', () => {
  const groups = groupPhotosByMonth(
    [
      { photoId: 'a', takenMonth: '2025-03' },
      { photoId: 'b', takenMonth: '2026-11' },
      { photoId: 'c', takenMonth: '2024-12' },
      { photoId: 'd', takenMonth: '2026-11' },
    ],
    NOV_17
  );
  assert.deepEqual(groups.map((g) => g.key), ['2026-11', '2025-03', '2024-12']);
  assert.deepEqual(groups[0].items.map((p) => p.photoId), ['b', 'd']);
});

test('filterGroupsByMonths：空选=全部，多选=只留选中月份', () => {
  const groups = groupPhotosByMonth(
    [
      { photoId: 'a', takenMonth: '2025-03' },
      { photoId: 'b', takenMonth: '2026-11' },
      { photoId: 'c', takenMonth: '2024-12' },
    ],
    NOV_17
  );
  assert.equal(filterGroupsByMonths(groups, []).length, 3);
  assert.deepEqual(
    filterGroupsByMonths(groups, ['2026-11', '2024-12']).map((g) => g.key),
    ['2026-11', '2024-12']
  );
});

test('collapsePhotos：正好 3 行不折叠，多 1 张才折叠（管理员 2 列 / 用户 3 列）', () => {
  const make = (n) => Array.from({ length: n }, (_, i) => ({ photoId: `p${i}` }));

  // 管理员 2 列 × 3 行 = 6：6 张不折叠，7 张折叠
  const admin6 = collapsePhotos(make(6), true);
  assert.equal(admin6.display.length, 6);
  assert.equal(admin6.overflow, false);
  assert.equal(admin6.limit, 6);
  const admin7 = collapsePhotos(make(7), true);
  assert.equal(admin7.display.length, 6);
  assert.equal(admin7.overflow, true);

  // 普通用户 3 列 × 3 行 = 9：9 张不折叠，10 张折叠
  const user9 = collapsePhotos(make(9), false);
  assert.equal(user9.display.length, 9);
  assert.equal(user9.overflow, false);
  assert.equal(user9.limit, 9);
  const user10 = collapsePhotos(make(10), false);
  assert.equal(user10.display.length, 9);
  assert.equal(user10.overflow, true);
  assert.equal(photoDisplayLimit(true), 6);
  assert.equal(photoDisplayLimit(false), 9);
});
