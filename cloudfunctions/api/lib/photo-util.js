'use strict';

const MAX_PHOTO_BYTES = 150 * 1024;

function isAdmin(role) {
  return role === 'admin' || role === 'owner';
}

// 审核开关：关闭时上传即 approved（v1 默认），开启时进 pending
function photoStatus(config) {
  return config && config.photoReviewRequired ? 'pending' : 'approved';
}

function canDeletePhoto(user, photo) {
  if (!user || !photo) return false;
  if (isAdmin(user.role)) return true;
  return photo.uploaderId === user._id;
}

function canSetCover(user) {
  return !!user && isAdmin(user.role);
}

module.exports = { MAX_PHOTO_BYTES, photoStatus, canDeletePhoto, canSetCover };
