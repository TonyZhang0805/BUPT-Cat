'use strict';

// 白名单投影：客户端能拿到的字段只能来自这些名单。
// 非管理员必须拿不到 location / pendingEdit / rejectReason / photos[].uploaderId。

const PUBLIC_CAT_FIELDS = [
  '_id',
  'name',
  'campus',
  'birthYear',
  'birthMonth',
  'breed',
  'intro',
  'coverPhotoId',
  'isNeutered',
  'isAdopted',
  'isInCatStar',
  'isMissing',
  'sex',
  'personalityTags',
  'likeTotal',
  'favoriteTotal',
  'status',
  'createdAt',
];

const ADMIN_CAT_FIELDS = ['location', 'pendingEdit', 'rejectReason'];

const PUBLIC_PHOTO_FIELDS = ['photoId', 'fileId', 'uploaderNickname', 'status', 'createdAt', 'takenMonth'];
const ADMIN_PHOTO_FIELDS = ['uploaderId'];

// 客户端可写字段（服务端字段永远不接受客户端传入）
const BASE_WRITABLE = ['name', 'campus', 'birthYear', 'birthMonth', 'intro', 'personalityTags', 'breed'];
const ADMIN_WRITABLE = ['location', 'isNeutered', 'isAdopted', 'isInCatStar', 'isMissing', 'sex'];

// 提交新猫时普通用户也能填的状态位（owner 2026-11-17 要求：提交时即可标记绝育/领养/返回喵星/失踪）；
// location 仍只有管理员能填；已提交后的修改仍按 updateCat 的规则（普通用户只能走 pendingEdit，
// pendingEdit 不接受 isMissing，也不接受 relations——关系在 handler 里单独处理）。
const SUBMIT_USER_WRITABLE = [...BASE_WRITABLE, 'sex', 'isNeutered', 'isAdopted', 'isInCatStar', 'isMissing'];

const WRITABLE = {
  submitCat: { user: SUBMIT_USER_WRITABLE, admin: [...BASE_WRITABLE, 'sex', ...ADMIN_WRITABLE] },
  updateCat: { user: [...BASE_WRITABLE], admin: [...BASE_WRITABLE, ...ADMIN_WRITABLE] },
};

function isAdmin(role) {
  return role === 'admin' || role === 'owner';
}

function pick(src, fields) {
  const out = {};
  if (!src || typeof src !== 'object') return out;
  for (const f of fields) {
    if (Object.prototype.hasOwnProperty.call(src, f) && src[f] !== undefined) out[f] = src[f];
  }
  return out;
}

function projectPhoto(photo, role) {
  const out = pick(photo, PUBLIC_PHOTO_FIELDS);
  if (isAdmin(role)) Object.assign(out, pick(photo, ADMIN_PHOTO_FIELDS));
  return out;
}

// 照片可见性：approved 所有人可见；pending 仅管理员 + 上传者本人可见（本人看到「待审」角标）
function photoVisible(photo, role, viewerId) {
  if (!photo) return false;
  if (photo.status === 'approved') return true;
  if (isAdmin(role)) return true;
  return !!viewerId && photo.uploaderId === viewerId;
}

// v2 字段默认值：旧数据没有这些字段时也要给客户端稳定类型
function withCatDefaults(out) {
  if (out.breed === undefined) out.breed = null;
  out.isMissing = out.isMissing === true;
  if (typeof out.favoriteTotal !== 'number') out.favoriteTotal = 0;
  return out;
}

function projectCat(cat, role, viewerId) {
  if (!cat || typeof cat !== 'object') return null;
  const out = pick(cat, PUBLIC_CAT_FIELDS);
  if (isAdmin(role)) Object.assign(out, pick(cat, ADMIN_CAT_FIELDS));
  out.photos = Array.isArray(cat.photos)
    ? cat.photos.filter((p) => photoVisible(p, role, viewerId)).map((p) => projectPhoto(p, role))
    : [];
  return withCatDefaults(out);
}

function pickWritable(role, action, payload) {
  const rule = WRITABLE[action];
  if (!rule) return {};
  return pick(payload, isAdmin(role) ? rule.admin : rule.user);
}

module.exports = {
  projectCat,
  projectPhoto,
  pickWritable,
  isAdmin,
  PUBLIC_CAT_FIELDS,
  ADMIN_CAT_FIELDS,
  BASE_WRITABLE,
  ADMIN_WRITABLE,
  SUBMIT_USER_WRITABLE,
};
