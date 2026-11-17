'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  currentMonth,
  isValidMonth,
  resolveTakenMonth,
  photoMonth,
} = require('../lib/photo-month');

// 2026-11-17 12:00 +08:00 = 2026-11-17T04:00:00Z
const NOV_17 = Date.UTC(2026, 10, 17, 4, 0, 0);

test('currentMonth：按 UTC+8 计算，月初边界正确', () => {
  assert.equal(currentMonth(NOV_17), '2026-11');
  // 2026-10-31T16:00Z = 2026-11-01 00:00 +08
  assert.equal(currentMonth(Date.UTC(2026, 9, 31, 16, 0, 0)), '2026-11');
  // 2026-10-31T15:59:59Z = 2026-10-31 23:59 +08
  assert.equal(currentMonth(Date.UTC(2026, 9, 31, 15, 59, 59)), '2026-10');
});

test('isValidMonth：只接受 YYYY-MM', () => {
  assert.equal(isValidMonth('2026-11'), true);
  assert.equal(isValidMonth('2026-01'), true);
  assert.equal(isValidMonth('2026-13'), false);
  assert.equal(isValidMonth('2026-00'), false);
  assert.equal(isValidMonth('26-11'), false);
  assert.equal(isValidMonth('2026-1'), false);
  assert.equal(isValidMonth(''), false);
  assert.equal(isValidMonth(null), false);
});

test('resolveTakenMonth：不传默认本月，合法月份保留，未来/非法返回 null', () => {
  assert.equal(resolveTakenMonth(undefined, NOV_17), '2026-11');
  assert.equal(resolveTakenMonth(null, NOV_17), '2026-11');
  assert.equal(resolveTakenMonth('', NOV_17), '2026-11');
  assert.equal(resolveTakenMonth('2025-03', NOV_17), '2025-03');
  assert.equal(resolveTakenMonth('2026-11', NOV_17), '2026-11');
  assert.equal(resolveTakenMonth('2026-12', NOV_17), null, '未来月份');
  assert.equal(resolveTakenMonth('2999-01', NOV_17), null);
  assert.equal(resolveTakenMonth('2026-13', NOV_17), null);
});

test('photoMonth：老照片没有 takenMonth 时兜底本月', () => {
  assert.equal(photoMonth({ takenMonth: '2024-06' }, NOV_17), '2024-06');
  assert.equal(photoMonth({}, NOV_17), '2026-11');
  assert.equal(photoMonth(null, NOV_17), '2026-11');
  assert.equal(photoMonth({ takenMonth: 'bad' }, NOV_17), '2026-11');
});
