'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin } = require('../lib/auth');
const { projectCat } = require('../lib/project');
const { validateCatFields, canApprove } = require('../lib/cat-edit');

const CATS = 'cats';
const MAX_LIMIT = 100;

async function findCat(db, id) {
  try {
    const res = await db.collection(CATS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function submitCat({ db, user, payload }) {
  const checked = validateCatFields(user.role, 'submitCat', payload);
  if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);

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

  const now = Date.now();
  const doc = {
    ...checked.value,
    campus,
    intro: checked.value.intro || '',
    photos: [],
    coverPhotoId: null,
    likeTotal: 0,
    sex: checked.value.sex === undefined ? null : checked.value.sex,
    isNeutered: !!checked.value.isNeutered,
    isAdopted: !!checked.value.isAdopted,
    isInCatStar: !!checked.value.isInCatStar,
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
  return { cat: projectCat({ ...doc, _id: res._id }, user.role) };
}

// 普通用户改已通过的猫 → 进待审编辑；管理员直接改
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
    location: cat.location,
    isNeutered: cat.isNeutered,
    isAdopted: cat.isAdopted,
    isInCatStar: cat.isInCatStar,
    ...patch,
  };
  const checked = validateCatFields(user.role, 'updateCat', merged);
  if (!checked.ok) throw new ApiError('VALIDATION', checked.errorKey);

  const now = Date.now();
  if (isAdmin(user)) {
    await db.collection(CATS).doc(cat._id).update({ data: { ...checked.value, updatedAt: now } });
    return { applied: true, pending: false };
  }

  const pendingEdit = { fields: checked.value, editBy: user._id, editAt: now };
  // pendingEdit 初始值是 null，直接写子文档会被 Mongo 拒绝（Cannot create field ... in element {pendingEdit: null}），
  // 必须用 db.command.set 整体替换该字段。
  const setter = db.command && db.command.set ? db.command.set(pendingEdit) : pendingEdit;
  await db.collection(CATS).doc(cat._id).update({ data: { pendingEdit: setter, updatedAt: now } });
  return { applied: false, pending: true };
}

async function deleteCat({ db, user, payload }) {
  if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const cat = await findCat(db, payload.id);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  await db.collection(CATS).doc(cat._id).update({ data: { deleted: true, updatedAt: Date.now() } });
  return { deleted: true };
}

// 待审列表：新建待审 + 待审编辑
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
    pendingNew: pendingNew.map((c) => projectCat(c, user.role)),
    pendingEdits: pendingEdits.map((c) => projectCat(c, user.role)),
  };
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
    await db.collection(CATS).doc(cat._id).update({
      data: { status: 'approved', rejectReason: null, updatedAt: now },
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
    await db.collection(CATS).doc(cat._id).update({ data: { pendingEdit: null, updatedAt: now } });
    return { rejected: true, editRejected: true };
  }
  if (cat.status === 'pending') {
    await db.collection(CATS).doc(cat._id).update({
      data: { status: 'rejected', rejectReason: reason, updatedAt: now },
    });
    return { rejected: true, editRejected: false };
  }
  throw new ApiError('CONFLICT', 'err.audit.nothingPending');
}

async function listMySubmissions({ db, user }) {
  const res = await db
    .collection(CATS)
    .where({ submittedBy: user._id, deleted: false })
    .orderBy('createdAt', 'desc')
    .limit(MAX_LIMIT)
    .get();
  const cats = ((res && res.data) || []).map((c) => {
    const projected = projectCat(c, user.role);
    // 提交者本人可见驳回理由与待审编辑摘要（设计 §3.4）
    if (c.submittedBy === user._id) {
      projected.rejectReason = c.rejectReason || null;
      projected.pendingEdit = c.pendingEdit ? { editAt: c.pendingEdit.editAt, fields: c.pendingEdit.fields } : null;
    }
    return projected;
  });
  return { cats };
}

module.exports = { submitCat, updateCat, deleteCat, listPending, approve, reject, listMySubmissions };
