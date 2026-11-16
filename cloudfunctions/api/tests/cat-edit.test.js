const test = require('node:test');
const assert = require('node:assert');
const { validateCatFields, applyPendingEdit, canApprove } = require('../lib/cat-edit');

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

test('validateCatFields：personalityTags 去重，上限跟随注册表长度', () => {
  const dup = validateCatFields('user', 'submitCat', { name: 'a', personalityTags: ['gentle', 'gentle', 'shy'] });
  assert.equal(dup.ok, true);
  assert.deepEqual(dup.value.personalityTags, ['gentle', 'shy']);
  const all = validateCatFields('user', 'submitCat', {
    name: 'a',
    personalityTags: ['gentle', 'nervous', 'friendly', 'shy', 'foodie'],
  });
  assert.equal(all.ok, true);
  assert.equal(all.value.personalityTags.length, 5);
});

test('validateCatFields：去掉未知字段，返回清洗后的值', () => {
  const out = validateCatFields('user', 'submitCat', { name: ' 橘座 ', likeTotal: 999, status: 'approved', intro: ' 胖 ' });
  assert.equal(out.ok, true);
  assert.equal(out.value.name, '橘座');
  assert.equal(out.value.intro, '胖');
  assert.equal('likeTotal' in out.value, false);
  assert.equal('status' in out.value, false);
});

test('applyPendingEdit：把 pendingEdit.fields 合并进猫本体', () => {
  const cat = { _id: 'c1', name: '旧名', intro: '旧简介', pendingEdit: { fields: { name: '新名' }, editBy: 'u1', editAt: 1 } };
  const out = applyPendingEdit(cat);
  assert.equal(out.name, '新名');
  assert.equal(out.intro, '旧简介');
  assert.equal(out.pendingEdit, null);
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
