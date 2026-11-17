'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  validateCatFields,
  initialTimestamps,
  changedTimestamps,
} = require('../lib/cat-edit');
const { BREED_KEYS } = require('../lib/breeds');

const USER = 'user';
const ADMIN = 'admin';

test('validateCatFields：breed 接受全部注册 key 与 null（未知）', () => {
  for (const key of BREED_KEYS) {
    const out = validateCatFields(USER, 'submitCat', { name: '猫', breed: key });
    assert.equal(out.ok, true, key);
    assert.equal(out.value.breed, key);
  }
  const unknown = validateCatFields(USER, 'submitCat', { name: '猫', breed: null });
  assert.equal(unknown.ok, true);
  assert.equal(unknown.value.breed, null);
});

test('validateCatFields：非法 breed → err.cat.breedInvalid', () => {
  for (const bad of ['unicorn', '', 123, {}]) {
    const out = validateCatFields(USER, 'submitCat', { name: '猫', breed: bad });
    assert.equal(out.ok, false);
    assert.equal(out.errorKey, 'err.cat.breedInvalid');
  }
});

test('validateCatFields：失踪与喵星互斥 → err.cat.missingAndStar', () => {
  // 普通用户提交时两个状态位都可写
  const out = validateCatFields(USER, 'submitCat', { name: '猫', isMissing: true, isInCatStar: true });
  assert.equal(out.ok, false);
  assert.equal(out.errorKey, 'err.cat.missingAndStar');

  // 管理员编辑时同样互相排斥（merged 里带上了另一状态）
  const admin = validateCatFields(ADMIN, 'updateCat', { name: '猫', isMissing: true, isInCatStar: true });
  assert.equal(admin.ok, false);
  assert.equal(admin.errorKey, 'err.cat.missingAndStar');

  // 只开一个状态不冲突
  const ok = validateCatFields(USER, 'submitCat', { name: '猫', isMissing: true, isInCatStar: false });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.isMissing, true);
});

test('validateCatFields：isMissing 归一成布尔（字符串 "false" 不能变 true）', () => {
  const out = validateCatFields(USER, 'submitCat', { name: '猫', isMissing: 'false' });
  assert.equal(out.value.isMissing, false);
});

test('validateCatFields：普通用户编辑（pendingEdit）不接受 isMissing，但可以改 breed', () => {
  const out = validateCatFields(USER, 'updateCat', { name: '猫', isMissing: true, breed: 'mixed' });
  assert.equal(out.ok, true);
  assert.equal('isMissing' in out.value, false, '普通用户 pendingEdit 不接受 isMissing');
  assert.equal(out.value.breed, 'mixed', '编辑允许改品种（BASE_WRITABLE）');
});

test('validateCatFields：管理员编辑可以改 isMissing', () => {
  const out = validateCatFields(ADMIN, 'updateCat', { name: '猫', isMissing: true });
  assert.equal(out.ok, true);
  assert.equal(out.value.isMissing, true);
});

test('initialTimestamps：新建时勾选写 now、未勾选为 null', () => {
  const flags = { isAdopted: true, isNeutered: false, isMissing: true, isInCatStar: false };
  assert.deepEqual(initialTimestamps(flags, 1234), {
    adoptedAt: 1234,
    neuteredAt: null,
    missingAt: 1234,
    catStarAt: null,
  });
});

test('changedTimestamps：false→true 写 now，true→false 清空，不变不改', () => {
  const previous = { isAdopted: true, isNeutered: false, isMissing: true, isInCatStar: false };
  const next = { isAdopted: false, isNeutered: true, isMissing: true, isInCatStar: false };
  assert.deepEqual(changedTimestamps(previous, next, 999), {
    adoptedAt: null,
    neuteredAt: 999,
  });
});

test('changedTimestamps：旧数据 true 但无时间戳时保持不变（不迁移历史）', () => {
  const legacy = { isNeutered: true, neuteredAt: undefined };
  assert.deepEqual(changedTimestamps(legacy, { isNeutered: true }, 999), {});
});

test('changedTimestamps：重新勾选写新时间（先取消再勾选的两次调用）', () => {
  const on = { isAdopted: false };
  const offPatch = changedTimestamps({ isAdopted: true }, on, 100);
  assert.deepEqual(offPatch, { adoptedAt: null });
  const backOnPatch = changedTimestamps(on, { isAdopted: true }, 200);
  assert.deepEqual(backOnPatch, { adoptedAt: 200 });
});
