const test = require('node:test');
const assert = require('node:assert');
const { validateCatFields, canApprove } = require('../lib/cat-edit');

test('validateCatFields：名字必填、≤20 字', () => {
  assert.equal(validateCatFields('user', 'submitCat', { name: '' }).ok, false);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a'.repeat(21) }).ok, false);
  assert.equal(validateCatFields('user', 'submitCat', { name: '橘座' }).ok, true);
});

test('validateCatFields：campus / sex 枚举校验', () => {
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', campus: 'beijing' }).ok, false);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', campus: 'shahe' }).ok, true);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', sex: 'unknown' }).ok, false);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', sex: null }).ok, true);
});

test('validateCatFields：简介 ≤500 字，标签必须来自枚举', () => {
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', intro: 'x'.repeat(501) }).ok, false);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', personalityTags: ['gentle'] }).ok, true);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', personalityTags: ['evil'] }).ok, false);
});

test('validateCatFields：personalityTags 去重，最多 4 个', () => {
  const dup = validateCatFields('user', 'submitCat', { name: 'a', personalityTags: ['gentle', 'gentle', 'shy'] });
  assert.equal(dup.ok, true);
  assert.deepEqual(dup.value.personalityTags, ['gentle', 'shy']);
  const four = validateCatFields('user', 'submitCat', {
    name: 'a',
    personalityTags: ['fearful', 'curious', 'lazy', 'grumpy'],
  });
  assert.equal(four.ok, true);
  assert.deepEqual(four.value.personalityTags, ['fearful', 'curious', 'lazy', 'grumpy']);
  const five = validateCatFields('user', 'submitCat', {
    name: 'a',
    personalityTags: ['fearful', 'curious', 'lazy', 'grumpy', 'gentle'],
  });
  assert.equal(five.ok, false);
  assert.equal(five.errorKey, 'err.cat.tagsTooMany');
});

test('validateCatFields：原有 5 个 key 仍合法（老数据零迁移）', () => {
  for (const key of ['gentle', 'nervous', 'friendly', 'shy', 'foodie']) {
    const out = validateCatFields('user', 'submitCat', { name: 'a', personalityTags: [key] });
    assert.equal(out.ok, true, key);
    assert.deepEqual(out.value.personalityTags, [key]);
  }
});

test('validateCatFields：去掉未知字段，返回清洗后的值', () => {
  const out = validateCatFields('user', 'submitCat', { name: ' 橘座 ', likeTotal: 999, status: 'approved', intro: ' 胖 ' });
  assert.equal(out.ok, true);
  assert.equal(out.value.name, '橘座');
  assert.equal(out.value.intro, '胖');
  assert.equal('likeTotal' in out.value, false);
  assert.equal('status' in out.value, false);
});

test('canApprove：只有 admin/owner 能审批，且不能审批自己的提交（? 允许，owner 首只猫就是自己提交的）', () => {
  assert.equal(canApprove({ role: 'user' }), false);
  assert.equal(canApprove({ role: 'admin' }), true);
  assert.equal(canApprove({ role: 'owner' }), true);
});

test('validateCatFields：出生年月选填，null 可通过；越界仍拒绝', () => {
  const unknown = validateCatFields('user', 'submitCat', { name: '未知生日猫', birthYear: null, birthMonth: null });
  assert.equal(unknown.ok, true);
  assert.equal(unknown.value.birthYear, null);
  assert.equal(unknown.value.birthMonth, null);

  const missing = validateCatFields('user', 'submitCat', { name: '没填生日猫' });
  assert.equal(missing.ok, true);
  assert.equal('birthYear' in missing.value, false);

  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', birthYear: 1800 }).ok, false);
  assert.equal(validateCatFields('user', 'submitCat', { name: 'a', birthMonth: 13 }).ok, false);
});

test('validateCatFields：状态位归一成布尔，字符串/数字不能伪装成 true', () => {
  const out = validateCatFields('user', 'submitCat', {
    name: 'a',
    isNeutered: 'false',
    isAdopted: 1,
    isInCatStar: { x: 1 },
    isMissing: 'false',
  });
  assert.equal(out.ok, true);
  assert.equal(out.value.isNeutered, false);
  assert.equal(out.value.isAdopted, false);
  assert.equal(out.value.isInCatStar, false);
  assert.equal(out.value.isMissing, false);

  const yes = validateCatFields('user', 'submitCat', { name: 'a', isNeutered: true, isInCatStar: true });
  assert.equal(yes.value.isNeutered, true);
  assert.equal(yes.value.isInCatStar, true);
});
