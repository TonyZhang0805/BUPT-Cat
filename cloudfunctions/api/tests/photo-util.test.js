const test = require('node:test');
const assert = require('node:assert');
const { photoStatus, canDeletePhoto, canSetCover, isValidFileId, MAX_PHOTO_BYTES } = require('../lib/photo-util');

test('photoStatus：审核开关关闭时直接 approved，开启时 pending', () => {
  assert.equal(photoStatus({ photoReviewRequired: false }), 'approved');
  assert.equal(photoStatus({ photoReviewRequired: true }), 'pending');
  assert.equal(photoStatus(null), 'approved');
});

test('canDeletePhoto：普通用户（含上传者本人）不能删图，仅 admin/owner 可以', () => {
  assert.equal(canDeletePhoto({ _id: 'u1', role: 'user' }), false);
  assert.equal(canDeletePhoto({ _id: 'u9', role: 'admin' }), true);
  assert.equal(canDeletePhoto({ _id: 'o1', role: 'owner' }), true);
});

test('isValidFileId：只接受本环境 cloud:// fileID', () => {
  assert.equal(isValidFileId('cloud://env-abc.bucket/path.png', 'env-abc'), true);
  assert.equal(isValidFileId('cloud://other-env.bucket/path.png', 'env-abc'), false);
  assert.equal(isValidFileId('https://example.com/a.png', 'env-abc'), false);
  assert.equal(isValidFileId('', 'env-abc'), false);
});

test('canSetCover：只有 admin/owner 能设封面', () => {
  assert.equal(canSetCover({ role: 'user' }), false);
  assert.equal(canSetCover({ role: 'admin' }), true);
  assert.equal(canSetCover({ role: 'owner' }), true);
});

test('图片大小兜底上限 5MB（客户端压缩到 ~400KB，服务端放宽兜底）', () => {
  assert.equal(MAX_PHOTO_BYTES, 5 * 1024 * 1024);
});
