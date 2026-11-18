'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const { projectPhoto } = require('../lib/project');
const { readConfigStrict } = require('../lib/bootstrap');
const {
  photoStatus,
  canDeletePhoto,
  canSetCover,
  isValidFileId,
  MAX_PHOTO_BYTES,
  randomPhotoId,
  normalizePhotoIds,
  assertPhotoSelectionLimit,
} = require('../lib/photo-util');
const { resolveTakenMonth } = require('../lib/photo-month');
const { findCat, appendPhoto, mutateCat, photoVersionOf } = require('../lib/cat-store');
const { nextCover } = require('../lib/cats-util');
const { deleteCloudFiles } = require('../lib/cloud-files');

// 照片墙批量删除一次最多处理多少张（全选一屏/多屏照片也够用）
const BATCH_DELETE_MAX = 100;
// 单猫照片上限：防止任意用户无限追加把猫文档撑大（审计建议）
const MAX_PHOTOS_PER_CAT = 100;

const CATS = 'cats';
// 一次上传（批量选图）共用一个 batchId：审核中心按 batchId 把同一次提交的多张照片
// 合成一条「N 张待审照片」，管理员可以一次审核多张。
const BATCH_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function normalizeBatchId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !BATCH_ID_RE.test(raw)) return undefined; // undefined = 非法
  return raw;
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
  if ((cat.photos || []).length >= MAX_PHOTOS_PER_CAT) {
    throw new ApiError('VALIDATION', 'err.photo.tooMany');
  }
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

  // 并发上传必须原子追加：以前是「读整条 photos → concat 一张 → 整个数组写回」，
  // 3 路并发时每路都基于同一份旧数组，后写回的把先写回的照片覆盖掉（9 张只落库 8 张）。
  const extra = !cat.coverPhotoId && status === 'approved' ? { coverPhotoId: photo.photoId } : null;
  const appended = await appendPhoto(db, cat._id, photo, extra);
  if (appended) {
    if (!appended.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
    return { photo: projectPhoto(photo), status };
  }

  // 极薄假 db / 老 SDK 没有 command.push 时的回退（真实云函数不会走到这里）
  const photos = (cat.photos || []).concat([photo]);
  const data = Object.assign({ photos, updatedAt: Date.now(), photosVersion: photoVersionOf(cat) + 1 }, extra || {});
  await db.collection(CATS).doc(cat._id).update({ data });
  return { photo: projectPhoto(photo), status };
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

async function deletePhoto({ db, cloud, user, payload }) {
  // 删除照片同样是整段 photos 读-改-写，和并发上传/审核交错会互相覆盖，统一走乐观锁重试
  let removedFileId = null;
  const out = await mutateCat(db, payload.catId, (cat) => {
    const photo = (cat.photos || []).filter((p) => p && p.photoId === payload.photoId)[0];
    if (!photo) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
    if (!canDeletePhoto(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

    const photos = (cat.photos || []).filter((p) => p && p.photoId !== payload.photoId);
    // 与批量删除保持一致：封面回退到剩余最早一张已通过照片，而不是留 null 依赖读侧兜底
    const coverPhotoId = nextCover(photos, cat.coverPhotoId || null);
    removedFileId = photo.fileId || null;
    return { data: { photos, coverPhotoId }, result: { deleted: true, coverPhotoId } };
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // 单张删除同样清理云存储文件（此前只有批量删除会清，文件会永久残留）
  await deleteCloudFiles(db, cloud, [removedFileId]);
  return out.result;
}

// 管理员/创建者在照片墙批量删除照片（选择模式 → 全选/多选 → 确认删除）。
// 与单张删除共用乐观锁：和并发上传/审核交错时不会互相覆盖；删完补封面、清理云存储文件。
async function deletePhotos({ db, cloud, user, payload }) {
  if (!canDeletePhoto(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  assertPhotoSelectionLimit(payload, BATCH_DELETE_MAX);
  const ids = normalizePhotoIds(payload, BATCH_DELETE_MAX);
  if (!ids.length) throw new ApiError('VALIDATION', 'err.photo.noSelection');

  let removedFiles = [];
  const out = await mutateCat(db, payload && payload.catId, (cat) => {
    const photos = cat.photos || [];
    const present = new Set(photos.filter((p) => p && p.photoId).map((p) => p.photoId));
    // 已被别人删掉的 id 跳过（幂等），全部都不在了才报 not found
    const removeIds = ids.filter((id) => present.has(id));
    if (!removeIds.length) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
    const removeSet = new Set(removeIds);
    const left = photos.filter((p) => !p || !removeSet.has(p.photoId));
    removedFiles = photos.filter((p) => p && removeSet.has(p.photoId)).map((p) => p.fileId);
    return {
      data: { photos: left, coverPhotoId: nextCover(left, cat.coverPhotoId || null) },
      result: { deleted: removeIds.length, photoIds: removeIds },
    };
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  await deleteCloudFiles(db, cloud, removedFiles);
  return out.result;
}

module.exports = { uploadPhoto, setCover, deletePhoto, deletePhotos };
