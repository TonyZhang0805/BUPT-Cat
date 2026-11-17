'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const {
  photoStatus,
  canDeletePhoto,
  canSetCover,
  isValidFileId,
  MAX_PHOTO_BYTES,
  randomPhotoId,
} = require('../lib/photo-util');

const CATS = 'cats';
const CONFIG = 'config';

async function findCat(db, id) {
  try {
    const res = await db.collection(CATS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function readConfig(db) {
  try {
    const res = await db.collection(CONFIG).doc('app').get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 客户端先把图压缩到目标体积再上传到云存储，这里登记 fileID；size 仅作兜底校验（≤5MB）
async function uploadPhoto({ db, cloud, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  const envId = (cloud.getWXContext && cloud.getWXContext().ENV) || '';
  if (!payload.fileId || !isValidFileId(payload.fileId, envId)) {
    throw new ApiError('VALIDATION', 'err.photo.invalidFileId');
  }
  if (payload.size && Number(payload.size) > MAX_PHOTO_BYTES) {
    throw new ApiError('VALIDATION', 'err.photo.tooLarge');
  }

  const config = await readConfig(db);
  // 管理员上传直接通过：管理员本身有审核权限，不能自己审自己；「照片需审核」只约束普通用户
  const status = isAdmin(user) ? 'approved' : photoStatus(config);
  const photo = {
    photoId: randomPhotoId(),
    fileId: payload.fileId,
    uploaderId: user._id,
    uploaderNickname: user.nicknameSet ? user.nickname : null,
    status,
    createdAt: Date.now(),
  };

  const photos = (cat.photos || []).concat([photo]);
  const data = { photos, updatedAt: Date.now() };
  if (!cat.coverPhotoId && status === 'approved') data.coverPhotoId = photo.photoId;
  await db.collection(CATS).doc(cat._id).update({ data });
  return { photo, status };
}

async function setCover({ db, user, payload }) {
  if (!canSetCover(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const photo = (cat.photos || []).filter((p) => p.photoId === payload.photoId)[0];
  if (!photo || photo.status !== 'approved') throw new ApiError('VALIDATION', 'err.photo.notFound');

  await db.collection(CATS).doc(cat._id).update({
    data: { coverPhotoId: photo.photoId, updatedAt: Date.now() },
  });
  return { coverPhotoId: photo.photoId };
}

async function deletePhoto({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const photo = (cat.photos || []).filter((p) => p.photoId === payload.photoId)[0];
  if (!photo) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
  if (!canDeletePhoto(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

  const photos = (cat.photos || []).filter((p) => p.photoId !== payload.photoId);
  const data = { photos, updatedAt: Date.now() };
  if (cat.coverPhotoId === payload.photoId) data.coverPhotoId = null; // 自动回退到最早 approved
  await db.collection(CATS).doc(cat._id).update({ data });
  return { deleted: true, coverPhotoId: data.coverPhotoId === null ? null : cat.coverPhotoId };
}

module.exports = { uploadPhoto, setCover, deletePhoto };
