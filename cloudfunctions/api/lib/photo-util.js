'use strict';

// 客户端会把图压到 ~400KB 再传；这里是兜底硬上限（owner 允许放宽到 5MB）
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

function isAdmin(role) {
  return role === 'admin' || role === 'owner';
}

// 审核开关：关闭时上传即 approved（v1 默认），开启时进 pending
function photoStatus(config) {
  return config && config.photoReviewRequired ? 'pending' : 'approved';
}

// 设计 §2.2：删图仅 admin/owner
function canDeletePhoto(user) {
  if (!user) return false;
  return isAdmin(user.role);
}

// 只接受本环境云存储的 fileID（cloud://<env>.<bucket>/<path>）
// 注意不能用子串匹配：`cloud://x/<env>y/...` 这类构造串也会命中。
// 取不到 envId 时直接拒绝，不能放行任意 cloud://（否则会登记到别的环境）。
function isValidFileId(fileId, envId) {
  if (typeof fileId !== 'string' || !fileId.startsWith('cloud://')) return false;
  if (!envId) return false;
  return fileId.startsWith(`cloud://${envId}.`);
}

function canSetCover(user) {
  return !!user && isAdmin(user.role);
}

function randomPhotoId() {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

module.exports = {
  MAX_PHOTO_BYTES,
  photoStatus,
  canDeletePhoto,
  canSetCover,
  isValidFileId,
  randomPhotoId,
};
