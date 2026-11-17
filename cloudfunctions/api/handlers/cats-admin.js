'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const { projectCat } = require('../lib/project');
const { validateCatFields, canApprove, initialTimestamps, changedTimestamps } = require('../lib/cat-edit');
const { isValidFileId, MAX_PHOTO_BYTES, randomPhotoId } = require('../lib/photo-util');
const { resolveTakenMonth } = require('../lib/photo-month');
const { prepareRelations, persistRelations, removeRelationsForCat } = require('../lib/relations');
const { removeWhere } = require('../lib/db-util');

const FAVORITES = 'cat_favorites';

const CATS = 'cats';
const MAX_LIMIT = 100;

const hasOwn = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

// 关系入参：submitCat 读 payload.relations；updateCat 兼容 payload.relations / payload.fields.relations。
// 不传 = 本次不改关系（PRD §5.2：关系不通过 pickWritable，单独校验与保存）。
function extractRelations(payload, fields) {
  if (hasOwn(payload, 'relations')) return { provided: true, list: payload.relations };
  if (hasOwn(fields, 'relations')) return { provided: true, list: fields.relations };
  return { provided: false, list: undefined };
}

async function findCat(db, id) {
  try {
    const res = await db.collection(CATS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function submitCat({ db, cloud, user, payload }) {
  const checked = validateCatFields(user.role, 'submitCat', payload);
  if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);

  // 选填一张照片：随提交一起进审核（管理员直接提交则立即通过）
  const now0 = Date.now();
  const envId = (cloud && cloud.getWXContext && cloud.getWXContext().ENV) || '';
  const photos = [];
  let coverPhotoId = null;
  if (payload.photoFileId) {
    if (!isValidFileId(payload.photoFileId, envId)) {
      throw new ApiError('VALIDATION', 'err.photo.invalidFileId');
    }
    if (payload.photoSize && Number(payload.photoSize) > MAX_PHOTO_BYTES) {
      throw new ApiError('VALIDATION', 'err.photo.tooLarge');
    }
    // 拍摄月份：新建猫随档案提交，管理员审核时可见；不传默认本月（PRD v2.2）
    const takenMonth = resolveTakenMonth(payload.photoTakenMonth, now0);
    if (!takenMonth) throw new ApiError('VALIDATION', 'err.photo.monthInvalid');
    const photoStatus = isAdmin(user) ? 'approved' : 'pending';
    const photo = {
      photoId: randomPhotoId(),
      fileId: payload.photoFileId,
      uploaderId: user._id,
      uploaderNickname: user.nicknameSet ? user.nickname : null,
      status: photoStatus,
      takenMonth,
      createdAt: now0,
    };
    photos.push(photo);
    if (photoStatus === 'approved') coverPhotoId = photo.photoId;
  }

  const campus = checked.value.campus || 'xitucheng';
  // 同校区同名查重（只与已通过的档案比较）
  const dup = await db
    .collection(CATS)
    .where({ campus, name: checked.value.name, status: 'approved', deleted: false })
    .limit(1)
    .get();
  if (dup && dup.data && dup.data.length) {
    throw new ApiError('CONFLICT', 'err.cat.nameTaken');
  }

  // 关系先校验（目标必须 approved && !deleted、类型/性别合法），再建猫；
  // 新猫此时还没有 _id，不可能自环。
  const relationInput = extractRelations(payload, null);
  const relationItems = relationInput.provided ? await prepareRelations(db, null, relationInput.list) : null;

  const now = Date.now();
  const isMissing = checked.value.isMissing === true;
  const isNeutered = !!checked.value.isNeutered;
  const isAdopted = !!checked.value.isAdopted;
  const isInCatStar = !!checked.value.isInCatStar;
  const doc = {
    ...checked.value,
    campus,
    intro: checked.value.intro || '',
    breed: checked.value.breed === undefined ? null : checked.value.breed,
    photos,
    coverPhotoId,
    likeTotal: 0,
    favoriteTotal: 0,
    sex: checked.value.sex === undefined ? null : checked.value.sex,
    isNeutered,
    isAdopted,
    isInCatStar,
    isMissing,
    // 时间戳由服务端按状态写入：勾选写 now、未勾选为 null（PRD §3.6）
    ...initialTimestamps({ isNeutered, isAdopted, isInCatStar, isMissing }, now),
    location: checked.value.location || '',
    personalityTags: checked.value.personalityTags || [],
    // 设计 §2.2：管理员提交直接生效，普通用户进待审
    status: isAdmin(user) ? 'approved' : 'pending',
    rejectReason: null,
    pendingEdit: null,
    deleted: false,
    submittedBy: user._id,
    createdAt: now,
    updatedAt: now,
  };
  const res = await db.collection(CATS).add({ data: doc });
  if (relationItems) {
    try {
      await persistRelations(db, { _id: res._id, sex: doc.sex }, relationItems, { now, actorId: user._id });
    } catch (e) {
      // 关系写失败：回滚刚建的猫，避免用户看到报错但猫已进待审/重试产生重复档案
      try {
        await db.collection(CATS).doc(res._id).remove();
      } catch (rollbackErr) {
        try {
          await db.collection(CATS).doc(res._id).update({ data: { deleted: true, updatedAt: Date.now() } });
        } catch (softErr) {
          /* 兜底也失败：关系已校验过，正常情况下不会走到这里 */
        }
      }
      throw e;
    }
  }
  return { cat: projectCat({ ...doc, _id: res._id }, user.role, user._id) };
}

// 普通用户改已通过的猫 → 进待审编辑；管理员直接改
// owner 2026-11-17 决定：普通用户只能编辑自己提交的猫（前端也不给入口）
async function updateCat({ db, user, payload }) {
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.submittedBy !== user._id && !isAdmin(user)) {
    throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  }
  if (!isAdmin(user) && cat.status !== 'approved') {
    throw new ApiError('CONFLICT', 'err.cat.notApproved');
  }

  // 局部编辑：与现有字段合并后再校验（否则只改简介会因缺 name 被拒）
  const patch = payload.fields || payload;
  const merged = {
    name: cat.name,
    campus: cat.campus,
    birthYear: cat.birthYear,
    birthMonth: cat.birthMonth,
    intro: cat.intro,
    personalityTags: cat.personalityTags,
    sex: cat.sex,
    breed: cat.breed,
    location: cat.location,
    isNeutered: cat.isNeutered,
    isAdopted: cat.isAdopted,
    isInCatStar: cat.isInCatStar,
    isMissing: cat.isMissing,
    ...patch,
  };
  const checked = validateCatFields(user.role, 'updateCat', merged);
  if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);

  // 关系不通过 pickWritable 处理：只有管理员能改已通过档案的关系；
  // 普通用户的 pendingEdit 不接受 relations（静默忽略，不落 pendingEdit）。
  const relationInput = extractRelations(payload, patch);
  const relationItems =
    isAdmin(user) && relationInput.provided ? await prepareRelations(db, cat._id, relationInput.list) : null;

  const now = Date.now();
  if (isAdmin(user)) {
    const finalFlags = {
      isNeutered: !!checked.value.isNeutered,
      isAdopted: !!checked.value.isAdopted,
      isInCatStar: !!checked.value.isInCatStar,
      isMissing: !!checked.value.isMissing,
    };
    // 只在状态真的变化时改时间戳（取消清空、重新勾选写新时间）
    const tsPatch = changedTimestamps(cat, finalFlags, now);
    const finalSex = checked.value.sex !== undefined ? checked.value.sex : cat.sex;
    const sexChanged = (cat.sex || null) !== (finalSex || null);
    // 先写关系再写猫：关系校验/写库失败时猫字段保持不变；性别变化时同步规范化 bId 侧角色
    if (relationItems || sexChanged) {
      await persistRelations(db, { _id: cat._id, sex: finalSex }, relationItems, {
        now,
        actorId: user._id,
        sexChanged,
      });
    }
    await db.collection(CATS).doc(cat._id).update({
      data: { ...checked.value, ...tsPatch, updatedAt: now },
    });
    return { applied: true, pending: false };
  }

  const pendingEdit = { fields: checked.value, editBy: user._id, editAt: now };
  // pendingEdit 初始值是 null，直接写子文档会被 Mongo 拒绝（Cannot create field ... in element {pendingEdit: null}），
  // 必须用 db.command.set 整体替换该字段。
  const setter = db.command && db.command.set ? db.command.set(pendingEdit) : pendingEdit;
  // 新的一次待审编辑：清掉上一次驳回留下的理由（否则用户会一直看到旧理由）
  await db.collection(CATS).doc(cat._id).update({ data: { pendingEdit: setter, rejectReason: null, updatedAt: now } });
  return { applied: false, pending: true };
}

async function deleteCat({ db, user, payload }) {
  if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  await db.collection(CATS).doc(cat._id).update({ data: { deleted: true, updatedAt: Date.now() } });
  // 删猫时清理两端关系 + 收藏（PRD §5.1/§5.3）；清理失败不阻塞删猫，读取时目标过滤兜底
  await removeRelationsForCat(db, cat._id);
  try {
    await removeWhere(db, FAVORITES, { catId: cat._id });
  } catch (e) {
    /* 集合不存在 / 清理失败不阻塞删猫 */
  }
  return { deleted: true };
}

// 把一只猫里的待审照片摊平成审核条目（审核中心「待审照片」分组）。
// 注意：只收「已通过档案」的追加照片——新提交档案自带的照片跟着「新提交」一起审，
// 不再单独出现在待审照片里（否则一次提交会在两个地方各通知一次）。
function flattenPendingPhotos(cats) {
  const rows = [];
  cats.forEach((cat) => {
    if (!cat || cat.deleted || cat.status !== 'approved') return;
    (cat.photos || []).forEach((photo) => {
      if (!photo || photo.status !== 'pending') return;
      rows.push({
        catId: cat._id,
        catName: cat.name,
        campus: cat.campus,
        photoId: photo.photoId,
        fileId: photo.fileId,
        uploaderNickname: photo.uploaderNickname || null,
        takenMonth: photo.takenMonth || null,
        createdAt: photo.createdAt || 0,
      });
    });
  });
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

function countPendingFrom(cats) {
  const newCats = cats.filter((c) => c.status === 'pending').length;
  const edits = cats.filter((c) => c.status === 'approved' && c.pendingEdit).length;
  const photos = flattenPendingPhotos(cats).length;
  return { newCats, edits, photos, total: newCats + edits + photos };
}

// 待审列表：新建待审 + 待审编辑 + 待审照片
async function listPending({ db, user }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const res = await db
    .collection(CATS)
    .where({ deleted: false })
    .orderBy('createdAt', 'desc')
    .limit(MAX_LIMIT)
    .get();
  const all = (res && res.data) || [];
  const pendingNew = all.filter((c) => c.status === 'pending');
  const pendingEdits = all.filter((c) => c.status === 'approved' && c.pendingEdit);
  return {
    pendingNew: pendingNew.map((c) => projectCat(c, user.role, user._id)),
    pendingEdits: pendingEdits.map((c) => projectCat(c, user.role, user._id)),
    pendingPhotos: flattenPendingPhotos(all),
    counts: countPendingFrom(all),
  };
}

// 审核红点：审核中心入口显示待审总数（新提交 + 待审编辑 + 待审照片）
async function countPending({ db, user }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const res = await db.collection(CATS).where({ deleted: false }).limit(MAX_LIMIT).get();
  return countPendingFrom((res && res.data) || []);
}

async function approve({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const now = Date.now();
  if (cat.pendingEdit) {
    // 纵深防御：合并前再跑一次白名单校验
    const checked = validateCatFields('user', 'updateCat', cat.pendingEdit.fields || {});
    if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);
    const fields = checked.value;
    await db.collection(CATS).doc(cat._id).update({
      data: { ...fields, pendingEdit: null, updatedAt: now },
    });
    return { approved: true, merged: true };
  }

  if (cat.status === 'pending') {
    // 提交时带的照片随档案一起过审：否则通过后档案会「没有照片」
    const photos = (cat.photos || []).map((p) =>
      p && p.status === 'pending' ? { ...p, status: 'approved' } : p
    );
    let coverPhotoId = cat.coverPhotoId || null;
    if (!coverPhotoId) {
      const first = photos.filter((p) => p && p.status === 'approved')[0];
      coverPhotoId = first ? first.photoId : null;
    }
    await db.collection(CATS).doc(cat._id).update({
      data: { status: 'approved', rejectReason: null, photos, coverPhotoId, updatedAt: now },
    });
    return { approved: true, merged: false };
  }
  throw new ApiError('CONFLICT', 'err.audit.nothingPending');
}

async function reject({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 200) : '';
  if (!reason) throw new ApiError('VALIDATION', 'err.audit.reasonRequired');

  const now = Date.now();
  if (cat.pendingEdit) {
    // 设计 §3.4：驳回待审编辑时清空 pendingEdit，同时把驳回理由留给提交者
    // （「我的提交」里展示；approved 的档案本身不变）
    await db.collection(CATS).doc(cat._id).update({
      data: { pendingEdit: null, rejectReason: reason, updatedAt: now },
    });
    return { rejected: true, editRejected: true };
  }
  if (cat.status === 'pending') {
    await db.collection(CATS).doc(cat._id).update({
      data: { status: 'rejected', rejectReason: reason, updatedAt: now },
    });
    // 驳回待审新猫：提交时预存的关系一并清理（PRD §5.3）
    await removeRelationsForCat(db, cat._id);
    return { rejected: true, editRejected: false };
  }
  throw new ApiError('CONFLICT', 'err.audit.nothingPending');
}

// 照片审核：通过单张待审照片（没有封面时自动设为封面）
async function approvePhoto({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');

  const photos = (cat.photos || []).slice();
  const index = photos.findIndex((p) => p && p.photoId === payload.photoId);
  if (index < 0) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
  if (photos[index].status === 'approved') throw new ApiError('CONFLICT', 'err.audit.nothingPending');

  photos[index] = { ...photos[index], status: 'approved' };
  const coverPhotoId = cat.coverPhotoId || photos[index].photoId;
  await db.collection(CATS).doc(cat._id).update({
    data: { photos, coverPhotoId, updatedAt: Date.now() },
  });
  return { approved: true, coverPhotoId };
}

// 照片驳回：直接把这张待审照片从档案里移除（若正好是封面则置空回退）
async function rejectPhoto({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');

  const target = (cat.photos || []).filter((p) => p && p.photoId === payload.photoId)[0];
  if (!target) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
  if (target.status !== 'pending') throw new ApiError('CONFLICT', 'err.audit.nothingPending');

  const photos = (cat.photos || []).filter((p) => p && p.photoId !== payload.photoId);
  const coverPhotoId = cat.coverPhotoId === payload.photoId ? null : cat.coverPhotoId || null;
  await db.collection(CATS).doc(cat._id).update({
    data: { photos, coverPhotoId, updatedAt: Date.now() },
  });
  return { rejected: true };
}

async function listMySubmissions({ db, user }) {
  const res = await db
    .collection(CATS)
    .where({ submittedBy: user._id, deleted: false })
    .orderBy('createdAt', 'desc')
    .limit(MAX_LIMIT)
    .get();
  const cats = ((res && res.data) || []).map((c) => {
    const projected = projectCat(c, user.role, user._id);
    // 提交者本人可见驳回理由与待审编辑摘要（设计 §3.4）
    if (c.submittedBy === user._id) {
      projected.rejectReason = c.rejectReason || null;
      projected.pendingEdit = c.pendingEdit ? { editAt: c.pendingEdit.editAt, fields: c.pendingEdit.fields } : null;
    }
    return projected;
  });
  return { cats };
}

module.exports = {
  submitCat,
  updateCat,
  deleteCat,
  listPending,
  countPending,
  approve,
  reject,
  approvePhoto,
  rejectPhoto,
  listMySubmissions,
};
