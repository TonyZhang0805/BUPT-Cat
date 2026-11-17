'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const { projectCat } = require('../lib/project');
const { validateCatFields, canApprove, initialTimestamps, changedTimestamps } = require('../lib/cat-edit');
const { isValidFileId, MAX_PHOTO_BYTES, randomPhotoId } = require('../lib/photo-util');
const { resolveTakenMonth } = require('../lib/photo-month');
const { prepareRelations, persistRelations, removeRelationsForCat, relationsForCat } = require('../lib/relations');
const { removeWhere } = require('../lib/db-util');
const { nextCover } = require('../lib/cats-util');
const { findCat, mutateCat } = require('../lib/cat-store');

const FAVORITES = 'cat_favorites';

const CATS = 'cats';
const MAX_LIMIT = 100;
// 待审新猫的「我的提交」照片槽位上限：一条提交只保留一张照片（owner 2026-11-17 规则，
// 删光后可再补一张，但不能在原照片之外追加第二张）
const MAX_PENDING_PHOTOS = 1;

const hasOwn = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

// 删除提交后清理云存储文件：失败不阻塞数据库删除（孤儿文件有专门清理任务）
async function deleteCloudFiles(cloud, fileIds) {
  const list = (fileIds || []).filter((id) => typeof id === 'string' && id.startsWith('cloud://'));
  if (!list.length || !cloud || typeof cloud.deleteFile !== 'function') return;
  try {
    await cloud.deleteFile({ fileList: list.slice(0, 50) });
  } catch (e) {
    /* 云存储删除失败不影响提交删除 */
  }
}

// 待审/我的提交条目需要展示提交者昵称（审计用户筛选/我的投稿）。
// 一次 in 查询即可；users 集合读失败时按空处理，不阻塞审核列表。
async function fetchUsersByIds(db, ids) {
  const uniq = [];
  (ids || []).forEach((id) => {
    if (id && uniq.indexOf(id) < 0) uniq.push(id);
  });
  const map = new Map();
  if (!uniq.length) return map;
  try {
    const cmd = db.command || {};
    const res = await db
      .collection('users')
      .where({ _id: cmd.in ? cmd.in(uniq) : uniq })
      .limit(MAX_LIMIT)
      .get();
    ((res && res.data) || []).forEach((u) => {
      if (u && u._id) map.set(u._id, u);
    });
  } catch (e) {
    /* users 读失败按未知昵称处理 */
  }
  return map;
}

function userLabel(user) {
  if (!user) return '';
  return user.nickname || user.username || '';
}

function firstPhotoFileId(cat) {
  const photos = (cat && cat.photos) || [];
  const hit = photos.filter((p) => p && p.fileId)[0];
  return hit ? hit.fileId : null;
}

// 我的提交条目：new（新猫）/ edit（待审编辑）/ photo（待审照片）
function mySubmissionItem(type, cat, extra) {
  return Object.assign(
    {
      type,
      status: 'pending',
      catId: cat._id,
      catName: cat.name || '',
      campus: cat.campus || '',
      thumbFileId: firstPhotoFileId(cat),
      submittedAt: cat.createdAt || 0,
    },
    extra || {}
  );
}

// 审核中心条目：同一份 pending 数据同时给旧分组（兼容）和新扁平 items
function pendingItem(type, cat, extra) {
  return Object.assign(
    {
      type,
      status: 'pending',
      catId: cat._id,
      catName: cat.name || '',
      campus: cat.campus || '',
      thumbFileId: firstPhotoFileId(cat),
      submittedAt: cat.createdAt || 0,
    },
    extra || {}
  );
}

// 关系入参：submitCat 读 payload.relations；updateCat 兼容 payload.relations / payload.fields.relations。
// 不传 = 本次不改关系（PRD §5.2：关系不通过 pickWritable，单独校验与保存）。
function extractRelations(payload, fields) {
  if (hasOwn(payload, 'relations')) return { provided: true, list: payload.relations };
  if (hasOwn(fields, 'relations')) return { provided: true, list: fields.relations };
  return { provided: false, list: undefined };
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
  // 同校区同名查重（只与已通过的档案比较）；关系校验与查重并行，少一次串行往返
  const relationInput = extractRelations(payload, null);
  const [dup, relationItems] = await Promise.all([
    db
      .collection(CATS)
      .where({ campus, name: checked.value.name, status: 'approved', deleted: false })
      .limit(1)
      .get(),
    relationInput.provided ? prepareRelations(db, null, relationInput.list) : Promise.resolve(null),
  ]);
  if (dup && dup.data && dup.data.length) {
    throw new ApiError('CONFLICT', 'err.cat.nameTaken');
  }
  // 关系先校验（目标必须 approved && !deleted、类型/性别合法），再建猫；
  // 新猫此时还没有 _id，不可能自环。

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
        uploaderId: photo.uploaderId || null,
        uploaderNickname: photo.uploaderNickname || null,
        takenMonth: photo.takenMonth || null,
        batchId: photo.batchId || null,
        createdAt: photo.createdAt || 0,
      });
    });
  });
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

// 一次提交（batchId）的多张照片合成一条审核；没有 batchId 的旧数据按
// 「猫 + 上传者」合并，这样历史上同一人往同一只猫传的多张待审照片也能一次审完。
function photoGroupKey(row) {
  if (!row) return '';
  if (row.batchId) return `batch:${row.batchId}`;
  return `legacy:${row.catId}:${row.uploaderId || 'unknown'}`;
}

function groupPendingPhotos(cats) {
  const groups = new Map();
  flattenPendingPhotos(cats).forEach((row) => {
    const key = photoGroupKey(row);
    let group = groups.get(key);
    if (!group) {
      group = {
        groupId: key,
        catId: row.catId,
        catName: row.catName,
        campus: row.campus,
        uploaderId: row.uploaderId || '',
        uploaderNickname: row.uploaderNickname || null,
        photoIds: [],
        photoCount: 0,
        thumbFileId: null,
        takenMonth: null,
        submittedAt: 0,
      };
      groups.set(key, group);
    }
    group.photoIds.push(row.photoId);
    group.photoCount = group.photoIds.length;
    if (!group.thumbFileId) group.thumbFileId = row.fileId;
    if (!group.takenMonth) group.takenMonth = row.takenMonth;
    if ((row.createdAt || 0) > group.submittedAt) group.submittedAt = row.createdAt || 0;
  });
  return Array.from(groups.values()).sort((a, b) => b.submittedAt - a.submittedAt);
}

function countPendingFrom(cats) {
  const newCats = cats.filter((c) => c.status === 'pending').length;
  const edits = cats.filter((c) => c.status === 'approved' && c.pendingEdit).length;
  // 红点/「共 N 条待审」按审核条目计数：同一次提交的多张照片算 1 条
  const photos = groupPendingPhotos(cats).length;
  return { newCats, edits, photos, total: newCats + edits + photos };
}

// 待审列表：新建待审 + 待审编辑 + 待审照片。
// 除旧的三组数组外，额外返回扁平 items（审核中心新版一条条展示，带类型/提交者）。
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
  const pendingPhotos = flattenPendingPhotos(all);
  const photoGroups = groupPendingPhotos(all);

  const userIds = [];
  pendingNew.forEach((c) => c.submittedBy && userIds.push(c.submittedBy));
  pendingEdits.forEach((c) => {
    if (c.submittedBy) userIds.push(c.submittedBy);
    if (c.pendingEdit && c.pendingEdit.editBy) userIds.push(c.pendingEdit.editBy);
  });
  pendingPhotos.forEach((p) => p.uploaderId && userIds.push(p.uploaderId));
  const usersById = await fetchUsersByIds(db, userIds);
  // 优先用 users 表的最新昵称（用户可能之后设置/修改了昵称）；读不到再退回照片上存的旧值
  const uploaderNameFor = (uploaderId, storedNickname) =>
    userLabel(usersById.get(uploaderId)) || displayNicknameForAudit(storedNickname) || '';

  const newItems = pendingNew.map((cat) => {
    const submitterId = cat.submittedBy || '';
    return pendingItem('new', cat, {
      submittedAt: cat.createdAt || 0,
      submitterId,
      submitterName: userLabel(usersById.get(submitterId)),
    });
  });
  const editItems = pendingEdits.map((cat) => {
    const submitterId = (cat.pendingEdit && cat.pendingEdit.editBy) || cat.submittedBy || '';
    return pendingItem('edit', cat, {
      submittedAt: (cat.pendingEdit && cat.pendingEdit.editAt) || cat.updatedAt || 0,
      submitterId,
      submitterName: userLabel(usersById.get(submitterId)),
    });
  });
  const photoItems = photoGroups.map((group) =>
    pendingItem('photo', { _id: group.catId, name: group.catName, campus: group.campus }, {
      thumbFileId: group.thumbFileId,
      submittedAt: group.submittedAt,
      // 兼容旧客户端：photoId 给组内第一张；新客户端用 groupId + photoIds 打开批量审核
      photoId: group.photoIds[0] || null,
      groupId: group.groupId,
      photoIds: group.photoIds,
      photoCount: group.photoCount,
      takenMonth: group.takenMonth || null,
      submitterId: group.uploaderId || '',
      submitterName: uploaderNameFor(group.uploaderId, group.uploaderNickname),
    })
  );
  const items = newItems
    .concat(editItems)
    .concat(photoItems)
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));

  return {
    pendingNew: pendingNew.map((c) => projectCat(c, user.role, user._id)),
    pendingEdits: pendingEdits.map((c) => projectCat(c, user.role, user._id)),
    pendingPhotos,
    items,
    counts: countPendingFrom(all),
  };
}

// 审核列表里的昵称只做兜底展示；前端 displayNickname 仍会把「铲屎官_x」翻译成系统文案
function displayNicknameForAudit(name) {
  return name || '';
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

  // 审核写入也走乐观锁：通过新猫时会把 photos 整体置为 approved，
  // 若此时提交者正好在编辑（换/删照片），直接整段写回会覆盖掉对方的修改。
  const out = await mutateCat(db, cat._id, (fresh) => {
    if (fresh.pendingEdit) {
      // 纵深防御：合并前再跑一次白名单校验
      const checked = validateCatFields('user', 'updateCat', fresh.pendingEdit.fields || {});
      if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);
      return { data: { ...checked.value, pendingEdit: null }, result: { approved: true, merged: true } };
    }
    if (fresh.status === 'pending') {
      // 提交时带的照片随档案一起过审：否则通过后档案会「没有照片」
      const photos = (fresh.photos || []).map((p) =>
        p && p.status === 'pending' ? { ...p, status: 'approved' } : p
      );
      const coverPhotoId = nextCover(photos, fresh.coverPhotoId || null);
      return {
        data: { status: 'approved', rejectReason: null, photos, coverPhotoId },
        result: { approved: true, merged: false },
      };
    }
    throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  return out.result;
}

async function reject({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 200) : '';
  if (!reason) throw new ApiError('VALIDATION', 'err.audit.reasonRequired');

  const out = await mutateCat(db, cat._id, (fresh) => {
    if (fresh.pendingEdit) {
      // 设计 §3.4：驳回待审编辑时清空 pendingEdit，同时把驳回理由留给提交者
      // （「我的提交」里展示；approved 的档案本身不变）
      return {
        data: { pendingEdit: null, rejectReason: reason },
        result: { rejected: true, editRejected: true },
      };
    }
    if (fresh.status === 'pending') {
      return {
        data: { status: 'rejected', rejectReason: reason },
        result: { rejected: true, editRejected: false },
      };
    }
    throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // 驳回待审新猫：提交时预存的关系一并清理（PRD §5.3）
  if (out.result && out.result.editRejected === false) await removeRelationsForCat(db, cat._id);
  return out.result;
}

// 批量照片审核的统一实现：只处理「当前仍是 pending」的照片，
// 已被别的管理员处理掉的照片跳过（幂等，不报错），全部处理完这条审核自然消失。
async function applyPhotoReview({ db, catId, photoIds, action }) {
  // 整段 photos 读-改-写在并发下会互相覆盖（审核写回时把刚上传的照片抹掉），
  // 统一走 cat-store 的乐观锁：版本冲突就重读最新照片重新审，最多重试 MAX_RETRIES 次。
  let remaining = 0;
  let coverBefore = null;
  const out = await mutateCat(db, catId, (cat) => {
    if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
    const photos = (cat.photos || []).slice();
    let approved = 0;
    let rejected = 0;
    photoIds.forEach((photoId) => {
      const index = photos.findIndex((p) => p && p.photoId === photoId && p.status === 'pending');
      if (index < 0) return;
      if (action === 'approve') {
        photos[index] = { ...photos[index], status: 'approved' };
        approved += 1;
      } else {
        // 驳回不删照片：上传者要在「我的提交 → 照片提交」里看到「已驳回」并自行删除，
        // 公开页面与审核中心都不再展示；文件等上传者删除时再清理。
        photos[index] = { ...photos[index], status: 'rejected' };
        rejected += 1;
      }
    });
    remaining = photos.filter((p) => p && p.status === 'pending').length;
    coverBefore = cat.coverPhotoId || null;
    if (!approved && !rejected) return null;
    const coverPhotoId = nextCover(photos, coverBefore);
    return {
      data: { photos, coverPhotoId },
      result: { approved, rejected, remaining, coverPhotoId },
    };
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (!out.changed) return { approved: 0, rejected: 0, remaining, coverPhotoId: coverBefore, changed: false };
  return Object.assign({ changed: true }, out.result);
}

// 审核入参里的照片 id：支持 photoIds 数组（批量）与单个 photoId（旧客户端兼容）
function normalizePhotoIds(payload) {
  const out = [];
  const push = (id) => {
    if (typeof id === 'string' && id && out.indexOf(id) < 0) out.push(id);
  };
  if (payload && Array.isArray(payload.photoIds)) payload.photoIds.forEach(push);
  if (payload && payload.photoId) push(payload.photoId);
  return out.slice(0, 50);
}

// 照片审核详情（审核中心点进一条「N 张待审照片」）：
// 只返回这次提交里仍是待审的照片，供管理员勾选/放大/批量通过或驳回。
async function getPhotoReview({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload && payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');

  const ids = normalizePhotoIds(payload);
  if (!ids.length) throw new ApiError('VALIDATION', 'err.audit.noSelection');
  const pending = (cat.photos || []).filter(
    (p) => p && p.status === 'pending' && ids.indexOf(p.photoId) >= 0
  );
  if (!pending.length) throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  const usersById = await fetchUsersByIds(db, pending.map((p) => p.uploaderId));
  const photos = pending.map((photo) => ({
    photoId: photo.photoId,
    fileId: photo.fileId,
    status: photo.status,
    takenMonth: photo.takenMonth || null,
    createdAt: photo.createdAt || 0,
    uploaderId: photo.uploaderId || '',
    uploaderName:
      userLabel(usersById.get(photo.uploaderId)) || displayNicknameForAudit(photo.uploaderNickname) || '',
  }));
  return {
    cat: { _id: cat._id, name: cat.name || '', campus: cat.campus || '' },
    photos,
    uploaderName: photos[0] ? photos[0].uploaderName : '',
  };
}

// 批量审核照片：approve 通过的置 approved（无封面时补封面）；reject 驳回的从档案移除。
// 未选中的照片保持待审（下次还能再审），全部审完这条审核条目自然从列表消失。
async function reviewPhotos({ db, cloud, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const action = payload && payload.action;
  if (action !== 'approve' && action !== 'reject') {
    throw new ApiError('VALIDATION', 'err.audit.actionInvalid');
  }
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
  const ids = normalizePhotoIds(payload);
  if (!ids.length) throw new ApiError('VALIDATION', 'err.audit.noSelection');
  const out = await applyPhotoReview({ db, catId: cat._id, photoIds: ids, action });
  if (!out.changed) throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  return out;
}

// 照片审核：通过单张待审照片（没有封面时自动设为封面）——旧接口保留兼容
async function approvePhoto({ db, cloud, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
  const target = (cat.photos || []).filter((p) => p && p.photoId === payload.photoId)[0];
  if (!target) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
  if (target.status !== 'pending') throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  const out = await applyPhotoReview({ db, catId: cat._id, photoIds: [payload.photoId], action: 'approve' });
  return { approved: true, coverPhotoId: out.coverPhotoId };
}

// 照片驳回：直接把这张待审照片从档案里移除（若正好是封面则置空回退）——旧接口保留兼容
async function rejectPhoto({ db, cloud, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
  const target = (cat.photos || []).filter((p) => p && p.photoId === payload.photoId)[0];
  if (!target) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
  if (target.status !== 'pending') throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  await applyPhotoReview({ db, catId: cat._id, photoIds: [payload.photoId], action: 'reject' });
  return { rejected: true };
}

// 上传者视角的照片分组：「我的提交」里同一次批量上传的照片合成一条（与审核中心一致）。
// 只展示还有「待审 / 已驳回」照片的分组；全部通过的分组不再出现在提交列表（状态在详情里看）。
// 旧数据没有 batchId 时每张单独成组，避免和历史上的已通过照片合并后永远无法整组删除。
function groupUploaderPhotos(cats, userId) {
  const groups = new Map();
  (cats || []).forEach((cat) => {
    if (!cat || cat.deleted || cat.status !== 'approved') return;
    (cat.photos || []).forEach((photo) => {
      if (!photo || !photo.photoId || photo.uploaderId !== userId) return;
      if (photo.status !== 'pending' && photo.status !== 'rejected' && photo.status !== 'approved') return;
      const key = `${photo.batchId ? `batch:${photo.batchId}` : `photo:${photo.photoId}`}@${cat._id}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          groupId: key,
          hasBatch: !!photo.batchId,
          catId: cat._id,
          catName: cat.name || '',
          campus: cat.campus || '',
          photoIds: [],
          deletableIds: [],
          approvedCount: 0,
          rejectedCount: 0,
          pendingCount: 0,
          thumbFileId: null,
          takenMonth: null,
          submittedAt: 0,
        };
        groups.set(key, group);
      }
      group.photoIds.push(photo.photoId);
      if (photo.status === 'approved') {
        group.approvedCount += 1;
      } else {
        group.deletableIds.push(photo.photoId);
        if (photo.status === 'rejected') group.rejectedCount += 1;
        else group.pendingCount += 1;
      }
      if (!group.thumbFileId && photo.status !== 'approved') group.thumbFileId = photo.fileId || null;
      if (!group.thumbFileId) group.thumbFileId = photo.fileId || null;
      if (!group.takenMonth) group.takenMonth = photo.takenMonth || null;
      if ((photo.createdAt || 0) > group.submittedAt) group.submittedAt = photo.createdAt || 0;
    });
  });
  return Array.from(groups.values())
    .filter((group) => {
      if (!group.photoIds.length) return false;
      // 批量上传的组审核完成后仍保留在「我的提交」里（显示「已审核」）；
      // 历史单张（无 batchId）没有「一次提交」概念，只在还有待审/已驳回照片时展示。
      if (group.hasBatch) return true;
      return group.pendingCount + group.rejectedCount > 0;
    })
    .sort((a, b) => b.submittedAt - a.submittedAt);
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

  // 扁平 items：自己提交的新猫 / 待审编辑 / 自己上传的待审照片
  // canDelete：待审/被驳回的提交可以由提交者自己删除（撤回），已通过的档案不行
  const items = [];
  ((res && res.data) || []).forEach((cat) => {
    if (cat.status === 'approved' && cat.pendingEdit) {
      items.push(
        mySubmissionItem('edit', cat, {
          status: 'pending',
          submittedAt: (cat.pendingEdit && cat.pendingEdit.editAt) || cat.updatedAt || 0,
          canDelete: true,
        })
      );
      return;
    }
    if (cat.status === 'pending' || cat.status === 'rejected' || cat.status === 'approved') {
      items.push(
        mySubmissionItem('new', cat, {
          status: cat.status,
          submittedAt: cat.createdAt || 0,
          rejectReason: cat.status === 'rejected' ? cat.rejectReason || null : null,
          canDelete: cat.status === 'pending' || cat.status === 'rejected',
        })
      );
    }
  });

  // 待审/已驳回照片可能在别人的已通过猫上：扫一遍已通过猫，按 uploaderId 分组。
  // 与审核中心一致：同一次批量上传的照片是一条「共 N 张照片」，点开看每张状态。
  try {
    const allRes = await db
      .collection(CATS)
      .where({ status: 'approved', deleted: false })
      .limit(MAX_LIMIT)
      .get();
    groupUploaderPhotos((allRes && allRes.data) || [], user._id).forEach((group) => {
      // 我的提交照片只有两种状态（owner 2026-11-18）：
      // 还有未审核的照片 → 待审核；全部审完（通过或驳回都算审核完）→ 已审核
      const status = group.pendingCount > 0 ? 'pending' : 'reviewed';
      items.push(
        mySubmissionItem('photo', { _id: group.catId, name: group.catName, campus: group.campus }, {
          status,
          groupId: group.groupId,
          photoId: group.photoIds[0] || null,
          photoIds: group.photoIds,
          deletableIds: group.deletableIds,
          photoCount: group.photoIds.length,
          approvedCount: group.approvedCount,
          rejectedCount: group.rejectedCount,
          pendingCount: group.pendingCount,
          thumbFileId: group.thumbFileId,
          takenMonth: group.takenMonth,
          submittedAt: group.submittedAt,
          // 只要这组照片有一张已通过，就不能整组删除，只能逐张删未通过/已驳回的
          canDelete: group.approvedCount === 0,
        })
      );
    });
  } catch (e) {
    /* 读已通过猫失败：只展示自己的新猫/编辑，不阻塞页面 */
  }

  items.sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
  return { cats, items };
}

// 我的提交详情：待审新猫 getCat 取不到，单独给提交者本人开一个受控读取入口。
async function getMySubmission({ db, user, payload }) {
  const cat = await findCat(db, payload && payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  const photoId = payload && payload.photoId;

  if (photoId) {
    const photo = (cat.photos || []).filter((p) => p && p.photoId === photoId)[0];
    if (!photo || photo.uploaderId !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    return {
      type: 'photo',
      status: photo.status,
      canEdit: photo.status === 'pending',
      canDelete: photo.status === 'pending' || photo.status === 'rejected',
      cat: { _id: cat._id, name: cat.name || '', campus: cat.campus || '' },
      photo: {
        photoId: photo.photoId,
        fileId: photo.fileId,
        status: photo.status,
        takenMonth: photo.takenMonth || null,
        createdAt: photo.createdAt || 0,
      },
    };
  }

  if (cat.submittedBy !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const type = cat.pendingEdit ? 'edit' : 'new';
  const projected = projectCat(cat, user.role, user._id);
  projected.rejectReason = cat.rejectReason || null;
  projected.pendingEdit = cat.pendingEdit
    ? { editAt: cat.pendingEdit.editAt, fields: cat.pendingEdit.fields }
    : null;
  const canEdit = type === 'new' ? cat.status === 'pending' || cat.status === 'rejected' : !!cat.pendingEdit;
  return {
    type,
    status: cat.status,
    canEdit,
    canDelete: canEdit,
    cat: projected,
    pendingEdit: projected.pendingEdit,
    relations: await relationsForCat(db, cat),
  };
}

// 「我的提交 → 照片提交」详情：上传者查看一次上传的多张照片及各自审核状态
// （待审无角标 / 已驳回 / 已通过），并据此决定能删哪些、能否整组删除。
async function getMyPhotoSubmission({ db, user, payload }) {
  const cat = await findCat(db, payload && payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
  const ids = normalizePhotoIds(payload);
  if (!ids.length) throw new ApiError('VALIDATION', 'err.audit.noSelection');
  const photos = (cat.photos || []).filter(
    (photo) => photo && ids.indexOf(photo.photoId) >= 0 && photo.uploaderId === user._id
  );
  if (!photos.length) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const counts = { approved: 0, rejected: 0, pending: 0 };
  photos.forEach((photo) => {
    if (photo.status === 'approved') counts.approved += 1;
    else if (photo.status === 'rejected') counts.rejected += 1;
    else counts.pending += 1;
  });
  return {
    type: 'photo',
    cat: { _id: cat._id, name: cat.name || '', campus: cat.campus || '' },
    photos: photos.map((photo) => ({
      photoId: photo.photoId,
      fileId: photo.fileId,
      status: photo.status,
      takenMonth: photo.takenMonth || null,
      createdAt: photo.createdAt || 0,
    })),
    counts,
    // 只要这组照片有一张已通过，就不能整组删除，只能逐张删待审/已驳回的
    canDelete: counts.approved === 0,
  };
}

// 编辑自己的待审/被驳回新猫：复用同一条待审记录（管理员只看到原条目内容变化）
async function updateMySubmission({ db, cloud, user, payload }) {
  const patch = (payload && payload.fields) || payload || {};
  const envId = (cloud && cloud.getWXContext && cloud.getWXContext().ENV) || '';
  let removedFiles = [];
  let finalChecked = null;
  // 编辑提交会改 photos，走乐观锁：和并发上传/审核交错时不会互相覆盖
  const out = await mutateCat(db, payload && payload.catId, (cat) => {
    if (cat.submittedBy !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    if (cat.status !== 'pending' && cat.status !== 'rejected') {
      throw new ApiError('CONFLICT', 'err.cat.notPendingEdit');
    }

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
    const checked = validateCatFields(user.role, 'submitCat', merged);
    if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);

    const now = Date.now();
    const oldPhotos = (cat.photos || []).filter((p) => p && p.photoId);
    const keepIds = Array.isArray(payload && payload.keepPhotoIds)
      ? payload.keepPhotoIds
      : oldPhotos.map((p) => p.photoId);
    const photos = oldPhotos.filter((p) => keepIds.indexOf(p.photoId) >= 0);
    const removed = oldPhotos
      .filter((p) => keepIds.indexOf(p.photoId) < 0)
      .map((p) => p.fileId);

    if (payload && payload.photoFileId) {
      if (!isValidFileId(payload.photoFileId, envId)) {
        throw new ApiError('VALIDATION', 'err.photo.invalidFileId');
      }
      if (payload.photoSize && Number(payload.photoSize) > MAX_PHOTO_BYTES) {
        throw new ApiError('VALIDATION', 'err.photo.tooLarge');
      }
      const takenMonth = resolveTakenMonth(payload.photoTakenMonth, now);
      if (!takenMonth) throw new ApiError('VALIDATION', 'err.photo.monthInvalid');

      // 照片槽位规则（owner 2026-11-17）：
      // 1) 点已有照片更换 → 替换该照片，保持同 photoId / 同一条审核；
      // 2) 用户先删掉原照片再选图 → 保留列表为空，等价于重新添加，允许（不能借此追加第二张）；
      // 3) 还留着原照片又传新图（没带 replacePhotoId）→ 拒绝，避免一条提交出现两张照片。
      const replaceId = payload.replacePhotoId;
      const target = replaceId ? photos.filter((p) => p.photoId === replaceId)[0] : null;
      if (target) {
        const index = photos.indexOf(target);
        photos[index] = {
          ...target,
          fileId: payload.photoFileId,
          takenMonth,
          createdAt: now,
        };
        removed.push(target.fileId);
      } else {
        if (photos.length >= MAX_PENDING_PHOTOS) {
          throw new ApiError('VALIDATION', 'err.photo.replaceOnly');
        }
        photos.push({
          photoId: randomPhotoId(),
          fileId: payload.photoFileId,
          uploaderId: user._id,
          uploaderNickname: user.nicknameSet ? user.nickname : null,
          status: 'pending',
          takenMonth,
          createdAt: now,
        });
      }
    }

    const flags = {
      isNeutered: !!checked.value.isNeutered,
      isAdopted: !!checked.value.isAdopted,
      isInCatStar: !!checked.value.isInCatStar,
      isMissing: !!checked.value.isMissing,
    };
    const tsPatch = changedTimestamps(cat, flags, now);
    const coverPhotoId =
      cat.coverPhotoId && photos.some((p) => p.photoId === cat.coverPhotoId)
        ? cat.coverPhotoId
        : photos[0]
        ? photos[0].photoId
        : null;

    finalChecked = checked.value;
    removedFiles = removed;
    return {
      data: {
        ...checked.value,
        ...tsPatch,
        photos,
        coverPhotoId,
        status: 'pending',
        rejectReason: null,
      },
      result: { submitted: true },
    };
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  if (hasOwn(payload, 'relations')) {
    const now = Date.now();
    const relationItems = await prepareRelations(db, out.cat._id, payload.relations);
    await persistRelations(db, { _id: out.cat._id, sex: finalChecked.sex }, relationItems, {
      now,
      actorId: user._id,
    });
  }
  // 换掉/删掉的照片文件不再被引用，尽力清理（新图不删）
  await deleteCloudFiles(
    cloud,
    removedFiles.filter((fileId) => fileId && fileId !== payload.photoFileId)
  );
  return { submitted: true };
}

// 提交者自己删除提交（撤回）：管理员那边不再需要审核。
// - 待审/被驳回的新猫：整条提交删除（含提交时预存的关系与照片文件）；
// - 待审编辑：只撤掉这一次待审编辑，已通过的档案保持不变；
// - 待审照片：只删掉这张待审照片，档案与其它照片保持不变。
// 已通过的提交不允许删除（档案只能由管理员删除）。
async function deleteMySubmission({ db, cloud, user, payload }) {
  const photoIds = normalizePhotoIds(payload);

  // 照片提交（一次上传的一张/多张）：删待审或已驳回的照片，已通过的照片不能删；
  // 删除后审核中心与公开页面都不再出现。
  if (photoIds.length) {
    let targets = [];
    // 删除会改 photos，走乐观锁：和并发上传/审核交错时不会互相覆盖
    const out = await mutateCat(db, payload && payload.catId, (cat) => {
      // 照片提交只存在于已通过档案；待审新猫的照片随整条提交一起管理
      if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.audit.photoInPendingCat');
      const photos = (cat.photos || []).slice();
      const picked = [];
      photoIds.forEach((photoId) => {
        const photo = photos.filter((p) => p && p.photoId === photoId)[0];
        if (!photo) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
        if (photo.uploaderId !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
        if (photo.status === 'approved') throw new ApiError('CONFLICT', 'err.photo.approvedCannotDelete');
        if (picked.indexOf(photo) < 0) picked.push(photo);
      });
      const removeIds = picked.map((photo) => photo.photoId);
      const left = photos.filter((photo) => !photo || removeIds.indexOf(photo.photoId) < 0);
      targets = picked.map((photo) => ({ photoId: photo.photoId, fileId: photo.fileId }));
      return {
        data: { photos: left, coverPhotoId: nextCover(left, cat.coverPhotoId || null) },
        result: { deleted: true, type: 'photo', count: picked.length },
      };
    });
    if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
    await deleteCloudFiles(cloud, targets.map((photo) => photo.fileId));
    return out.result;
  }

  const cat = await findCat(db, payload && payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  const now = Date.now();
  if (cat.submittedBy !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

  // 待审编辑：撤掉 pendingEdit 即可，已通过的档案与照片都不动
  if (cat.status === 'approved') {
    if (!cat.pendingEdit) throw new ApiError('CONFLICT', 'err.cat.notDeletable');
    if (cat.pendingEdit.editBy && cat.pendingEdit.editBy !== user._id) {
      throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    }
    await db.collection(CATS).doc(cat._id).update({
      data: { pendingEdit: null, updatedAt: now },
    });
    return { deleted: true, type: 'edit' };
  }

  if (cat.status !== 'pending' && cat.status !== 'rejected') {
    throw new ApiError('CONFLICT', 'err.cat.notDeletable');
  }

  // 待审/被驳回的新猫：整条提交删除，管理员列表与红点自然不再包含
  const files = (cat.photos || []).map((p) => p && p.fileId).filter(Boolean);
  await removeRelationsForCat(db, cat._id);
  try {
    await removeWhere(db, FAVORITES, { catId: cat._id });
  } catch (e) {
    /* 收藏集合不存在/清理失败不阻塞删除 */
  }
  try {
    await db.collection(CATS).doc(cat._id).remove();
  } catch (e) {
    // 删除失败退化为软删除：读侧都过滤 deleted:true，效果一致
    await db.collection(CATS).doc(cat._id).update({ data: { deleted: true, updatedAt: now } });
  }
  await deleteCloudFiles(cloud, files);
  return { deleted: true, type: 'new' };
}

// 替换自己的一张待审照片（照片墙/新猫上传后的照片）：保留同 photoId，审核条目不变
async function replaceMyPendingPhoto({ db, cloud, user, payload }) {
  const envId = (cloud && cloud.getWXContext && cloud.getWXContext().ENV) || '';
  if (!isValidFileId(payload.fileId, envId)) throw new ApiError('VALIDATION', 'err.photo.invalidFileId');
  if (payload.size && Number(payload.size) > MAX_PHOTO_BYTES) {
    throw new ApiError('VALIDATION', 'err.photo.tooLarge');
  }
  const takenMonth = resolveTakenMonth(payload.takenMonth);
  if (!takenMonth) throw new ApiError('VALIDATION', 'err.photo.monthInvalid');

  const out = await mutateCat(db, payload && payload.catId, (cat) => {
    if (cat.status !== 'approved') throw new ApiError('NOT_FOUND', 'err.cat.notFound');
    const photos = (cat.photos || []).slice();
    const index = photos.findIndex((p) => p && p.photoId === payload.photoId);
    if (index < 0) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
    if (photos[index].uploaderId !== user._id || photos[index].status !== 'pending') {
      throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    }
    photos[index] = {
      ...photos[index],
      fileId: payload.fileId,
      takenMonth,
      createdAt: Date.now(),
    };
    return { data: { photos }, result: { photo: photos[index] } };
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  return out.result;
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
  getPhotoReview,
  reviewPhotos,
  listMySubmissions,
  getMySubmission,
  getMyPhotoSubmission,
  updateMySubmission,
  deleteMySubmission,
  replaceMyPendingPhoto,
};
