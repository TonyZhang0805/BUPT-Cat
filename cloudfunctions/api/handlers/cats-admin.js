'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const { projectCat, projectPhoto } = require('../lib/project');
const { validateCatFields, canApprove, initialTimestamps, changedTimestamps } = require('../lib/cat-edit');
const {
  isValidFileId,
  MAX_PHOTO_BYTES,
  randomPhotoId,
  normalizePhotoIds,
  assertPhotoSelectionLimit,
} = require('../lib/photo-util');
const { resolveTakenMonth } = require('../lib/photo-month');
const { prepareRelations, persistRelations, removeRelationsForCat, relationsForCat } = require('../lib/relations');
const { removeWhere, fetchAll, updateWhere } = require('../lib/db-util');
const { nextCover } = require('../lib/cats-util');
const { findCat, mutateCat, photoVersionOf } = require('../lib/cat-store');
const { deleteCloudFiles } = require('../lib/cloud-files');

const FAVORITES = 'cat_favorites';
const LIKES = 'cat_likes';
const COMMENTS = 'comments';

const CATS = 'cats';
const MAX_LIMIT = 100;
// 待审新猫的「我的提交」照片槽位上限：一条提交只保留一张照片（owner 2026-11-17 规则，
// 删光后可再补一张，但不能在原照片之外追加第二张）
const MAX_PENDING_PHOTOS = 1;

const hasOwn = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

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
    // 分页取全量（审计）：以前 limit(100)，审核列表 >100 个提交人时昵称会丢；
    // 只在 admin 列表使用，读全量 users 可接受。
    const rows = await fetchAll(db, 'users', {});
    rows.forEach((u) => {
      if (u && u._id && uniq.indexOf(u._id) >= 0) map.set(u._id, u);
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

// 我的提交条目：new（新猫）/ photo（待审照片）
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
      // 关系写失败：先清掉本次可能已写入的关系行，再回滚刚建的猫，
      // 避免用户看到报错但留下无主 cat_relations（复查修复）
      try {
        await removeRelationsForCat(db, res._id);
      } catch (relationErr) {
        /* 关系清理失败不阻塞猫回滚 */
      }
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

// 修改已通过档案：仅管理员可直接改（v2.12 移除普通用户「待审编辑」流程后不再有编辑审核）
async function updateCat({ db, user, payload }) {
  if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // PRD v2.12：管理员只可直接修改「已通过档案」；未通过提交应走审核流程（审计）
  if (cat.status !== 'approved') throw new ApiError('CONFLICT', 'err.cat.notEditable');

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

  // 改名同样要遵守同校区同名约束（排除自己），避免管理员把猫改成已有名字
  const finalName = checked.value.name;
  const finalCampus = checked.value.campus || cat.campus || 'xitucheng';
  const nameChanged = finalName !== cat.name || finalCampus !== (cat.campus || 'xitucheng');
  if (nameChanged) {
    const dup = await db
      .collection(CATS)
      .where({ campus: finalCampus, name: finalName, status: 'approved', deleted: false })
      .limit(1)
      .get();
    if (dup && dup.data && dup.data.some((row) => row._id !== cat._id)) {
      throw new ApiError('CONFLICT', 'err.cat.nameTaken');
    }
  }

  // 关系不通过 pickWritable 处理：只有管理员能改已通过档案的关系。
  const relationInput = extractRelations(payload, patch);
  const relationItems = relationInput.provided
    ? await prepareRelations(db, cat._id, relationInput.list)
    : null;

  const now = Date.now();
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
  // 只写本次 patch 里的字段（审计：以前把合并后的全部字段写回，两个管理员并发改不同字段会静默覆盖）。
  const WRITABLE_KEYS = [
    'name', 'campus', 'birthYear', 'birthMonth', 'intro', 'personalityTags', 'breed',
    'sex', 'location', 'isNeutered', 'isAdopted', 'isInCatStar', 'isMissing',
  ];
  const changed = {};
  WRITABLE_KEYS.forEach((key) => {
    if (hasOwn(patch, key) && checked.value[key] !== undefined) changed[key] = checked.value[key];
  });
  await db.collection(CATS).doc(cat._id).update({
    data: { ...changed, ...tsPatch, updatedAt: now },
  });

  // 并发改名 check-then-act 的写后复查（与 approve 同款）：
  // 两个管理员并发改成同名时，后写的一方回滚名字并报 nameTaken，保证 approved 同名 ≤1。
  if (nameChanged) {
    try {
      const dupRes = await db
        .collection(CATS)
        .where({ campus: finalCampus, name: finalName, status: 'approved', deleted: false })
        .limit(10)
        .get();
      const conflicts = ((dupRes && dupRes.data) || []).filter(
        (row) => row && row._id !== cat._id
      );
      if (conflicts.length) {
        try {
          await db.collection(CATS).doc(cat._id).update({
            data: { name: cat.name, campus: cat.campus, updatedAt: Date.now() },
          });
        } catch (rollbackErr) {
          console.error('[api] updateCat name rollback failed:', rollbackErr);
        }
        throw new ApiError('CONFLICT', 'err.cat.nameTaken');
      }
    } catch (e) {
      if (e instanceof ApiError) throw e;
      /* 复查读失败：保持已写入，避免回滚掉正常改名 */
      console.error('[api] updateCat duplicate recheck failed:', e);
    }
  }
  return { applied: true, pending: false };
}

async function deleteCat({ db, user, payload }) {
  if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // 软删同时把冗余计数归零：明细已清，保留旧总数会破坏「总数 = 明细之和」不变式
  await db.collection(CATS).doc(cat._id).update({
    data: { deleted: true, likeTotal: 0, favoriteTotal: 0, updatedAt: Date.now() },
  });
  // 删猫时清理两端关系、收藏、点赞与评论（PRD §5.1/§5.3）：
  // 以前漏了 cat_likes，会留下「已删猫的点赞明细」；对账/注销等路径会反复兜底。
  await removeRelationsForCat(db, cat._id);
  const cleanups = [
    removeWhere(db, FAVORITES, { catId: cat._id }),
    removeWhere(db, LIKES, { catId: cat._id }),
  ];
  for (const task of cleanups) {
    try {
      await task;
    } catch (e) {
      /* 集合不存在 / 清理失败不阻塞删猫 */
    }
  }
  try {
    await updateWhere(db, COMMENTS, { catId: cat._id }, { deleted: true, updatedAt: Date.now() });
  } catch (e) {
    /* 评论集合不存在 / 清理失败不阻塞删猫 */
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
  // 红点/「共 N 条待审」按审核条目计数：同一次提交的多张照片算 1 条
  const photos = groupPendingPhotos(cats).length;
  return { newCats, photos, total: newCats + photos };
}

// 待审列表：新建待审 + 待审照片（v2.12 起不再有「待审编辑」）。
// 除旧的数组外，额外返回扁平 items（审核中心新版一条条展示，带类型/提交者）。
async function listPending({ db, user }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  // 分页取全量（审计 F9）：以前只扫前 100 只猫，数据量上来后较早的待审照片会
  // 从审核中心/我的提交里静默消失。
  const all = (await fetchAll(db, CATS, { deleted: false })).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  const pendingNew = all.filter((c) => c.status === 'pending');
  const pendingPhotos = flattenPendingPhotos(all);
  const photoGroups = groupPendingPhotos(all);

  const userIds = [];
  pendingNew.forEach((c) => c.submittedBy && userIds.push(c.submittedBy));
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
    .concat(photoItems)
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));

  return {
    pendingNew: pendingNew.map((c) => projectCat(c, user.role, user._id)),
    pendingPhotos,
    items,
    counts: countPendingFrom(all),
  };
}

// 审核列表里的昵称只做兜底展示；前端 displayNickname 仍会把「铲屎官_x」翻译成系统文案
function displayNicknameForAudit(name) {
  return name || '';
}

// 审核红点：审核中心入口显示待审总数（新提交 + 待审照片）
async function countPending({ db, user }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const all = await fetchAll(db, CATS, { deleted: false });
  return countPendingFrom(all);
}

async function approve({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  // 通过前复查同校区同名：提交时的查重只对比「当时的已通过猫」，
  // 两条同名待审先后通过仍会产生重复档案
  if (cat.status === 'pending') {
    const dup = await db
      .collection(CATS)
      .where({
        campus: cat.campus || 'xitucheng',
        name: cat.name,
        status: 'approved',
        deleted: false,
      })
      .limit(1)
      .get();
    if (dup && dup.data && dup.data.length) throw new ApiError('CONFLICT', 'err.cat.nameTaken');
  }

  // 审核写入也走乐观锁：通过新猫时会把 photos 整体置为 approved，
  // 若此时提交者正好在编辑（换/删照片），直接整段写回会覆盖掉对方的修改。
  const out = await mutateCat(db, cat._id, (fresh) => {
    if (fresh.status === 'pending') {
      // 提交时带的照片随档案一起过审：否则通过后档案会「没有照片」
      const approvedPhotoIds = [];
      const photos = (fresh.photos || []).map((p) => {
        if (p && p.status === 'pending') {
          approvedPhotoIds.push(p.photoId);
          return { ...p, status: 'approved' };
        }
        return p;
      });
      const coverPhotoId = nextCover(photos, fresh.coverPhotoId || null);
      return {
        data: { status: 'approved', rejectReason: null, photos, coverPhotoId },
        result: { approved: true, approvedPhotoIds },
      };
    }
    throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  // 并发通过同名待审的 TOCTOU（审计）：两个请求都可能在对方写库前完成查重。
  // 写成功后复查同校区同名已通过档案，发现重复就把本猫回滚为待审并报 nameTaken，
  // 保证不会出现两条同名已通过档案（极端交错下双方都回滚，最多重试一次审核）。
  try {
    const dupRes = await db
      .collection(CATS)
      .where({
        campus: out.cat.campus || 'xitucheng',
        name: out.cat.name,
        status: 'approved',
        deleted: false,
      })
      .limit(10)
      .get();
    const conflicts = ((dupRes && dupRes.data) || []).filter(
      (row) => row && row._id !== out.cat._id
    );
    if (conflicts.length) {
      const approvedPhotoIds = (out.result && out.result.approvedPhotoIds) || [];
      try {
        await mutateCat(db, out.cat._id, (fresh) => {
          if (fresh.status !== 'approved') return null;
          const undo = new Set(approvedPhotoIds);
          const photos = (fresh.photos || []).map((p) =>
            p && undo.has(p.photoId) ? { ...p, status: 'pending' } : p
          );
          return {
            data: { status: 'pending', rejectReason: null, photos, coverPhotoId: null },
            result: {},
          };
        });
      } catch (e) {
        /* 回滚失败也不返回成功：至少让本次调用报冲突，避免第二条同名通过 */
      }
      throw new ApiError('CONFLICT', 'err.cat.nameTaken');
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    /* 复查读失败：已通过写入保持（无法回滚更糟），记录日志 */
    console.error('[api] approve duplicate recheck failed:', e);
  }
  return { approved: true };
}

async function reject({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 200) : '';
  if (!reason) throw new ApiError('VALIDATION', 'err.audit.reasonRequired');

  const out = await mutateCat(db, cat._id, (fresh) => {
    if (fresh.status === 'pending') {
      return {
        data: { status: 'rejected', rejectReason: reason },
        result: { rejected: true },
      };
    }
    throw new ApiError('CONFLICT', 'err.audit.nothingPending');
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // 驳回待审新猫：提交时预存的关系一并清理（PRD §5.3）
  await removeRelationsForCat(db, cat._id);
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

// 照片审核详情（审核中心点进一条「N 张待审照片」）：
// 只返回这次提交里仍是待审的照片，供管理员勾选/放大/批量通过或驳回。
async function getPhotoReview({ db, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  assertPhotoSelectionLimit(payload, 50);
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

// 批量审核照片：approve 通过的置 approved（无封面时补封面）；reject 驳回的保留照片并置 rejected
// （上传者可在「我的提交 → 照片提交」里看到并删除，公开页与审核中心不再展示）。
// 未选中的照片保持待审（下次还能再审），全部审完这条审核条目自然从列表消失。
async function reviewPhotos({ db, cloud, user, payload }) {
  if (!canApprove(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  assertPhotoSelectionLimit(payload, 50);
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
  // 分页取全量（审计 F9）：自己的提交和照片可能挂在第 100 条之后
  const ownCats = (await fetchAll(db, CATS, { submittedBy: user._id, deleted: false })).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  const cats = ownCats.map((c) => {
    const projected = projectCat(c, user.role, user._id);
    // 提交者本人可见新猫驳回理由（设计 §3.4）
    if (c.submittedBy === user._id) {
      projected.rejectReason = c.rejectReason || null;
    }
    return projected;
  });

  // 扁平 items：自己提交的新猫 / 自己上传的待审照片
  // canDelete：待审/被驳回的提交可以由提交者自己删除（撤回），已通过的档案不行
  const items = [];
  const submitterId = user._id;
  const submitterName = user.nickname || user.username || '';
  ownCats.forEach((cat) => {
    if (cat.status === 'pending' || cat.status === 'rejected' || cat.status === 'approved') {
      items.push(
        mySubmissionItem('new', cat, {
          status: cat.status,
          submittedAt: cat.createdAt || 0,
          submitterId,
          submitterName,
          rejectReason: cat.status === 'rejected' ? cat.rejectReason || null : null,
          canDelete: cat.status === 'pending' || cat.status === 'rejected',
        })
      );
    }
  });

  // 待审/已驳回照片可能在别人的已通过猫上：扫一遍已通过猫，按 uploaderId 分组。
  // 与审核中心一致：同一次批量上传的照片是一条「共 N 张照片」，点开看每张状态。
  try {
    const approvedCats = await fetchAll(db, CATS, { status: 'approved', deleted: false });
    groupUploaderPhotos(approvedCats, user._id).forEach((group) => {
      // 我的提交照片只有两种状态（owner 2026-11-18）：
      // 还有未审核的照片 → 待审核；全部审完（通过或驳回都算审核完）→ 已审核
      const status = group.pendingCount > 0 ? 'pending' : 'reviewed';
      items.push(
        mySubmissionItem('photo', { _id: group.catId, name: group.catName, campus: group.campus }, {
          status,
          groupId: group.groupId,
          submitterId,
          submitterName,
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
  const projected = projectCat(cat, user.role, user._id);
  projected.rejectReason = cat.rejectReason || null;
  const canEdit = cat.status === 'pending' || cat.status === 'rejected';
  return {
    type: 'new',
    status: cat.status,
    canEdit,
    canDelete: canEdit,
    // 照片并发版本（审计 F2）：客户端重新提交时带回，服务端发现照片被别处改过就拒绝
    photosVersion: photoVersionOf(cat),
    cat: projected,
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
  // 照片参数类型校验（审计 F10）：以前 keepPhotoIds 传成字符串会被静默当成「保留全部」，
  // 用户的删除意图直接丢失且接口返回成功。
  if (hasOwn(payload, 'keepPhotoIds') && !Array.isArray(payload.keepPhotoIds)) {
    throw new ApiError('VALIDATION', 'err.photo.invalidParams');
  }
  if (payload && payload.replacePhotoId !== undefined && typeof payload.replacePhotoId !== 'string') {
    throw new ApiError('VALIDATION', 'err.photo.invalidParams');
  }
  if (payload && payload.photosVersion !== undefined && typeof payload.photosVersion !== 'number') {
    throw new ApiError('VALIDATION', 'err.photo.invalidParams');
  }
  // 关系先校验：否则关系目标失效时接口报错，但名字/照片/状态已经落库（部分成功）
  const relationItems = hasOwn(payload, 'relations')
    ? await prepareRelations(db, payload && payload.catId, payload.relations)
    : null;
  // 改名也要遵守同校区同名约束（submitCat 已查重，这里此前会绕过）
  const current = await findCat(db, payload && payload.catId);
  if (
    current &&
    current.submittedBy === user._id &&
    (current.status === 'pending' || current.status === 'rejected')
  ) {
    const rawName = patch.name !== undefined ? patch.name : current.name;
    const mergedName = typeof rawName === 'string' ? rawName.trim() : '';
    const mergedCampus = patch.campus !== undefined ? patch.campus : current.campus || 'xitucheng';
    if (mergedName) {
      const dup = await db
        .collection(CATS)
        .where({ campus: mergedCampus, name: mergedName, status: 'approved', deleted: false })
        .limit(1)
        .get();
      if (dup && dup.data && dup.data.length) throw new ApiError('CONFLICT', 'err.cat.nameTaken');
    }
  }
  // 编辑提交会改 photos，走乐观锁：和并发上传/审核交错时不会互相覆盖
  const out = await mutateCat(db, payload && payload.catId, (cat) => {
    if (cat.submittedBy !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    if (cat.status !== 'pending' && cat.status !== 'rejected') {
      throw new ApiError('CONFLICT', 'err.cat.notPendingEdit');
    }
    // 客户端加载后照片又被别处改过：拒绝本次提交，避免把另一端刚换的照片静默删掉（审计 F2）。
    // 旧客户端不传 photosVersion，保持兼容（下面 keepPhotoIds ⊆ 现有照片的校验仍生效）。
    if (
      typeof (payload && payload.photosVersion) === 'number' &&
      payload.photosVersion !== photoVersionOf(cat)
    ) {
      throw new ApiError('CONFLICT', 'err.photo.stale');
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
    // keepPhotoIds 必须都是当前真实存在的照片：出现未知 id 说明客户端基于旧列表操作（审计 F2）
    const knownIds = new Set(oldPhotos.map((p) => p.photoId));
    if (keepIds.some((id) => !knownIds.has(id))) {
      throw new ApiError('CONFLICT', 'err.photo.stale');
    }
    const photos = oldPhotos.filter((p) => keepIds.indexOf(p.photoId) >= 0);
    const removed = oldPhotos
      .filter((p) => keepIds.indexOf(p.photoId) < 0)
      .map((p) => p.fileId);
    let target = null;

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
      target = replaceId ? photos.filter((p) => p.photoId === replaceId)[0] : null;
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

    // 历史数据可能残留 >1 张照片：重新提交时收敛到单槽位（审计 F3）；
    // 优先保留本次替换目标，其次原封面，最后第一张，其余照片文件清理。
    if (photos.length > MAX_PENDING_PHOTOS) {
      const preferredId =
        (target && target.photoId) ||
        (cat.coverPhotoId && photos.some((p) => p.photoId === cat.coverPhotoId)
          ? cat.coverPhotoId
          : '') ||
        (photos[0] && photos[0].photoId) ||
        '';
      const kept = photos.filter((p) => p.photoId === preferredId).slice(0, MAX_PENDING_PHOTOS);
      const dropped = photos.filter((p) => kept.indexOf(p) < 0);
      photos.splice(0, photos.length, ...kept);
      // 被收敛掉的照片文件不再被引用，走统一清理
      dropped.forEach((p) => {
        if (p.fileId) removed.push(p.fileId);
      });
    }

    const flags = {
      isNeutered: !!checked.value.isNeutered,
      isAdopted: !!checked.value.isAdopted,
      isInCatStar: !!checked.value.isInCatStar,
      isMissing: !!checked.value.isMissing,
    };
    const tsPatch = changedTimestamps(cat, flags, now);
    // 封面只指向已通过照片（审计 F12）：待审新猫的照片不能当封面（与 submitCat 一致），
    // 否则 projectCat 会下发「有 coverPhotoId 但没有对应可见照片」的悬空组合。
    const approvedPhotos = photos.filter((p) => p && p.status === 'approved');
    const coverPhotoId =
      cat.coverPhotoId && approvedPhotos.some((p) => p.photoId === cat.coverPhotoId)
        ? cat.coverPhotoId
        : approvedPhotos[0]
        ? approvedPhotos[0].photoId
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

  // 换掉/删掉的照片文件不再被引用，先清理（新图不删）。放在关系写入前：
  // 即使关系写失败，猫字段/照片已经落库，旧文件也不该再保留（审计：半写路径）。
  await deleteCloudFiles(
    db,
    cloud,
    removedFiles.filter((fileId) => fileId && fileId !== payload.photoFileId)
  );
  if (relationItems) {
    const now = Date.now();
    try {
      await persistRelations(db, { _id: out.cat._id, sex: finalChecked.sex }, relationItems, {
        now,
        actorId: user._id,
      });
    } catch (e) {
      // 猫字段/照片已落库，关系没写完：不能用 VALIDATION（客户端会误以为没有落库并删候选文件），
      // 也不能假装成功；返回 INTERNAL，用户刷新后可继续编辑关系（审计：半写 + 错误码语义）。
      console.error('[api] updateMySubmission persistRelations failed:', e);
      throw new ApiError('INTERNAL', 'err.INTERNAL');
    }
  }
  return { submitted: true };
}

// 提交者自己删除提交（撤回）：管理员那边不再需要审核。
// - 待审/被驳回的新猫：整条提交删除（含提交时预存的关系与照片文件）；
// - 待审编辑：只撤掉这一次待审编辑，已通过的档案保持不变；
// - 待审照片：只删掉这张待审照片，档案与其它照片保持不变。
// 已通过的提交不允许删除（档案只能由管理员删除）。
async function deleteMySubmission({ db, cloud, user, payload }) {
  // 超过一次处理上限时明确报错，不能静默只删前 N 张（审计）
  assertPhotoSelectionLimit(payload, 50);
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
        // 已被删掉的 id 跳过（重试/多端同时删除时保持幂等），全部都不在了才报 not found
        if (!photo) return;
        if (photo.uploaderId !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
        if (photo.status === 'approved') throw new ApiError('CONFLICT', 'err.photo.approvedCannotDelete');
        if (picked.indexOf(photo) < 0) picked.push(photo);
      });
      // 全部 id 都已被删掉：幂等成功（重试/多端同时删除），不再报「照片不存在」（审计）
      if (!picked.length) {
        return {
          result: { deleted: true, type: 'photo', count: 0, photoIds: [] },
        };
      }
      const removeIds = picked.map((photo) => photo.photoId);
      const left = photos.filter((photo) => !photo || removeIds.indexOf(photo.photoId) < 0);
      targets = picked.map((photo) => ({ photoId: photo.photoId, fileId: photo.fileId }));
      return {
        data: { photos: left, coverPhotoId: nextCover(left, cat.coverPhotoId || null) },
        result: { deleted: true, type: 'photo', count: picked.length },
      };
    });
    // 猫已不存在（重试/已删）：幂等返回 count 0，不抛 NOT_FOUND
    if (!out.ok) return { deleted: true, type: 'photo', count: 0, photoIds: [] };
    await deleteCloudFiles(db, cloud, targets.map((photo) => photo.fileId));
    return out.result;
  }

  // 待审/被驳回新猫：两阶段删除（审计 F5/F13）
  // 1) mutateCat 乐观锁置 deleted:true，并在重试后基于最新文档取照片文件列表：
  //    与并发编辑交错时不会漏掉刚换上去的新文件（旧实现读旧文档清理，会留孤儿）；
  // 2) 物理删除 + 清关系/收藏/云文件。
  // 不存在或已经删掉 → 幂等成功（旧实现重试会报 NOT_FOUND）。
  const out = await mutateCat(db, payload && payload.catId, (cat) => {
    if (cat.submittedBy !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    if (cat.status !== 'pending' && cat.status !== 'rejected') {
      throw new ApiError('CONFLICT', 'err.cat.notDeletable');
    }
    const files = (cat.photos || []).map((p) => p && p.fileId).filter(Boolean);
    return {
      data: { deleted: true, updatedAt: Date.now() },
      result: { files },
    };
  });
  if (!out.ok) return { deleted: true, type: 'new' };
  const files = (out.result && out.result.files) || [];
  try {
    await db.collection(CATS).where({ _id: out.cat._id, deleted: true }).remove();
  } catch (e) {
    /* 物理删除失败保留软删状态；读侧都过滤 deleted:true，效果一致 */
  }
  await removeRelationsForCat(db, out.cat._id);
  try {
    await removeWhere(db, FAVORITES, { catId: out.cat._id });
  } catch (e) {
    /* 收藏集合不存在/清理失败不阻塞删除 */
  }
  await deleteCloudFiles(db, cloud, files);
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

  let oldFileId = null;
  const out = await mutateCat(db, payload && payload.catId, (cat) => {
    if (cat.status !== 'approved') throw new ApiError('NOT_FOUND', 'err.cat.notFound');
    const photos = (cat.photos || []).slice();
    const index = photos.findIndex((p) => p && p.photoId === payload.photoId);
    if (index < 0) throw new ApiError('NOT_FOUND', 'err.photo.notFound');
    const photo = photos[index];
    if (photo.uploaderId !== user._id) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
    // 照片已被管理员审核：旧实现统一报 FORBIDDEN（「无权限」），容易误导（审计 F7）
    if (photo.status !== 'pending') {
      throw new ApiError('CONFLICT', 'err.photo.alreadyReviewed');
    }
    if (photo.fileId && photo.fileId !== payload.fileId) oldFileId = photo.fileId;
    photos[index] = {
      ...photo,
      fileId: payload.fileId,
      takenMonth,
      createdAt: Date.now(),
    };
    // 返回投影后的字段，不把数据库原始照片对象（uploaderId 等）透给客户端（审计 F6）
    return { data: { photos }, result: { photo: projectPhoto(photos[index], user.role) } };
  });
  if (!out.ok) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  // 被替换掉的旧文件不再被引用，成功后清理（审计 F4）
  if (oldFileId) await deleteCloudFiles(db, cloud, [oldFileId]);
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
