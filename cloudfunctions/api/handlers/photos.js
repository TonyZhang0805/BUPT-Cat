'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const { readConfigStrict } = require('../lib/bootstrap');
const {
  photoStatus,
  canDeletePhoto,
  canSetCover,
  isValidFileId,
  MAX_PHOTO_BYTES,
  randomPhotoId,
} = require('../lib/photo-util');
const { resolveTakenMonth } = require('../lib/photo-month');

const CATS = 'cats';
// 一次上传（批量选图）共用一个 batchId：审核中心按 batchId 把同一次提交的多张照片
// 合成一条「N 张待审照片」，管理员可以一次审核多张。
const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function normalizeBatchId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !BATCH_ID_RE.test(raw)) return undefined; // undefined = 非法
  return raw;
}

async function findCat(db, id) {
  try {
    const res = await db.collection(CATS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// config 读取失败必须 fail-closed（向上抛），不能当默认值：
// 否则一次读失败就会让「照片需审核」失效、普通用户照片直接通过。
const readConfig = readConfigStrict;

// 客户端先把图压缩到目标体积再上传到云存储，这里登记 fileID；size 仅作兜底校验（≤5MB）
async function uploadPhoto({ db, cloud, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // 设计 §3.3：只收「已通过档案」的追加照片；新提交/被驳回档案的照片随档案一起审，
  // 否则提交者能在档案通过前先自行往照片墙塞图（审核 / approve 时会被一并置通过）。
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
  const envId = (cloud.getWXContext && cloud.getWXContext().ENV) || '';
  if (!payload.fileId || !isValidFileId(payload.fileId, envId)) {
    throw new ApiError('VALIDATION', 'err.photo.invalidFileId');
  }
  if (payload.size && Number(payload.size) > MAX_PHOTO_BYTES) {
    throw new ApiError('VALIDATION', 'err.photo.tooLarge');
  }

  // 拍摄月份：一次上传的几张共用同一个值；不传默认本月（PRD v2.2）
  const takenMonth = resolveTakenMonth(payload.takenMonth);
  if (!takenMonth) throw new ApiError('VALIDATION', 'err.photo.monthInvalid');

  const batchId = normalizeBatchId(payload.batchId);
  if (batchId === undefined) throw new ApiError('VALIDATION', 'err.photo.invalidBatch');

  const config = await readConfig(db);
  // 管理员上传直接通过：管理员本身有审核权限，不能自己审自己；「照片需审核」只约束普通用户
  const status = isAdmin(user) ? 'approved' : photoStatus(config);
  const photo = {
    photoId: randomPhotoId(),
    fileId: payload.fileId,
    uploaderId: user._id,
    uploaderNickname: user.nicknameSet ? user.nickname : null,
    status,
    takenMonth,
    createdAt: Date.now(),
    batchId,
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
  if (cat.coverPhotoId === payload.photoId) data.coverPhotoId = null; // 读侧 resolveCover 回退到最早 approved
  await db.collection(CATS).doc(cat._id).update({ data });
  return { deleted: true, coverPhotoId: data.coverPhotoId === null ? null : cat.coverPhotoId };
}

module.exports = { uploadPhoto, setCover, deletePhoto };
