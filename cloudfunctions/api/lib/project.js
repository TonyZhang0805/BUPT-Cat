'use strict';

// 白名单投影：客户端能拿到的字段只能来自这些名单。
// 非管理员必须拿不到 location / pendingEdit / rejectReason / photos[].uploaderId。

const PUBLIC_CAT_FIELDS = [
  '_id',
  'name',
  'campus',
  'birthYear',
  'birthMonth',
  'intro',
  'coverPhotoId',
  'isNeutered',
  'isAdopted',
  'isInCatStar',
  'sex',
  'personalityTags',
  'likeTotal',
  'status',
  'createdAt',
];

const ADMIN_CAT_FIELDS = ['location', 'pendingEdit', 'rejectReason'];

const PUBLIC_PHOTO_FIELDS = ['photoId', 'fileId', 'uploaderNickname', 'status', 'createdAt'];
const ADMIN_PHOTO_FIELDS = ['uploaderId'];

// 客户端可写字段（服务端字段永远不接受客户端传入）
const BASE_WRITABLE = ['name', 'campus', 'birthYear', 'birthMonth', 'intro', 'personalityTags'];
const ADMIN_WRITABLE = ['location', 'isNeutered', 'isAdopted', 'isInCatStar', 'sex'];

// 提交新猫时普通用户也能填的状态位（owner 2026-11-17 要求：提交时即可标记绝育/领养/返回喵星）；
// location 仍只有管理员能填；已提交后的修改仍按 updateCat 的规则（普通用户只能走 pendingEdit，且不含这些状态位）
const SUBMIT_USER_WRITABLE = [...BASE_WRITABLE, 'sex', 'isNeutered', 'isAdopted', 'isInCatStar'];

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

function projectCat(cat, role, viewerId) {
  if (!cat || typeof cat !== 'object') return null;
  const out = pick(cat, PUBLIC_CAT_FIELDS);
  if (isAdmin(role)) Object.assign(out, pick(cat, ADMIN_CAT_FIELDS));
  // 客户端据此决定是否显示「编辑档案」：管理员直接改；普通登录用户只能对已通过的档案提修改（→ 待审）
  out.canEdit = isAdmin(role) || (!!viewerId && cat.status === 'approved');
  out.photos = Array.isArray(cat.photos)
    ? cat.photos.filter((p) => photoVisible(p, role, viewerId)).map((p) => projectPhoto(p, role))
    : [];
  return out;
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
};
