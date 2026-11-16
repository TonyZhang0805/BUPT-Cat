const test = require('node:test');
const assert = require('node:assert');
const { canComment, validateContent, canDeleteComment } = require('../lib/comments-util');

const now = 1700000000000;

test('未被禁言的用户可以评论', () => {
  assert.equal(canComment({ role: 'user', mutedUntil: null }, now), true);
});

test('禁言未到期的用户不能评论', () => {
  assert.equal(canComment({ role: 'user', mutedUntil: now + 1000 }, now), false);
});

test('禁言已过期的用户可以评论', () => {
  assert.equal(canComment({ role: 'user', mutedUntil: now - 1 }, now), true);
});

test('管理员/owner 不受禁言影响', () => {
  assert.equal(canComment({ role: 'admin', mutedUntil: now + 99999 }, now), true);
  assert.equal(canComment({ role: 'owner', mutedUntil: now + 99999 }, now), true);
});

test('validateContent：去空白后 1–200 字有效', () => {
  assert.deepEqual(validateContent('  好可爱  '), { ok: true, value: '好可爱' });
  assert.equal(validateContent('a'.repeat(200)).ok, true);
});

test('validateContent：空 / 超长 / 非字符串 无效', () => {
  assert.equal(validateContent('   ').ok, false);
  assert.equal(validateContent('a'.repeat(201)).ok, false);
  assert.equal(validateContent(null).ok, false);
  assert.equal(validateContent(123).ok, false);
});

test('canDeleteComment：作者本人可删', () => {
  assert.equal(canDeleteComment({ _id: 'u1', role: 'user' }, { userId: 'u1' }), true);
});

test('canDeleteComment：管理员可删他人评论', () => {
  assert.equal(canDeleteComment({ _id: 'u2', role: 'admin' }, { userId: 'u1' }), true);
  assert.equal(canDeleteComment({ _id: 'u2', role: 'owner' }, { userId: 'u1' }), true);
});

test('canDeleteComment：普通用户不能删他人评论', () => {
  assert.equal(canDeleteComment({ _id: 'u2', role: 'user' }, { userId: 'u1' }), false);
});
