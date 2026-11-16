const test = require('node:test');
const assert = require('node:assert');
const { photoStatus, canDeletePhoto, canSetCover, MAX_PHOTO_BYTES } = require('../lib/photo-util');

test('photoStatus：审核开关关闭时直接 approved，开启时 pending', () => {
  assert.equal(photoStatus({ photoReviewRequired: false }), 'approved');
  assert.equal(photoStatus({ photoReviewRequired: true }), 'pending');
  assert.equal(photoStatus(null), 'approved');
});

test('canDeletePhoto：上传者本人可删自己的照片', () => {
  assert.equal(canDeletePhoto({ _id: 'u1', role: 'user' }, { uploaderId: 'u1' }), true);
});

test('canDeletePhoto：管理员可删任意照片，普通用户不能删他人照片', () => {
  assert.equal(canDeletePhoto({ _id: 'u9', role: 'admin' }, { uploaderId: 'u1' }), true);
  assert.equal(canDeletePhoto({ _id: 'u9', role: 'user' }, { uploaderId: 'u1' }), false);
});

test('canSetCover：只有 admin/owner 能设封面', () => {
  assert.equal(canSetCover({ role: 'user' }), false);
  assert.equal(canSetCover({ role: 'admin' }), true);
  assert.equal(canSetCover({ role: 'owner' }), true);
});

test('图片大小上限 150KB', () => {
  assert.equal(MAX_PHOTO_BYTES, 150 * 1024);
});
