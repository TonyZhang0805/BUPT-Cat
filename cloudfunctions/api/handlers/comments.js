'use strict';

const { ApiError } = require('../lib/respond');
const { canComment, validateContent, canDeleteComment } = require('../lib/comments-util');
const { isAdmin } = require('../lib/auth');

const COMMENTS = 'comments';
const USERS = 'users';
const CATS = 'cats';
const MAX_LIMIT = 100;

function projectComment(comment, user, authorRole) {
  const out = {
    _id: comment._id,
    catId: comment.catId,
    nickname: comment.nickname,
    content: comment.content,
    createdAt: comment.createdAt,
  };
  // 只有有权限的人拿到"可删"标记，前端据此决定是否显示删除按钮
  if (canDeleteComment(user, comment, authorRole)) out.canDelete = true;
  return out;
}

async function findUser(db, id) {
  if (!id) return null;
  try {
    const res = await db.collection(USERS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function findCat(db, id) {
  if (!id || typeof id !== 'string') return null;
  try {
    const res = await db.collection(CATS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 取评论作者角色：{ userId: role }（用于判断删除权限）。
// 按唯一作者逐个按 _id 取文档（云数据库 _id 的 in 查询在不同环境下不稳定，
// 评论作者数量本来就少，逐个 get 更可靠）。
async function readAuthorRoles(db, comments) {
  const ids = [];
  (comments || []).forEach((comment) => {
    if (comment && comment.userId && ids.indexOf(comment.userId) < 0) ids.push(comment.userId);
  });
  const roleById = {};
  await Promise.all(
    ids.map(async (id) => {
      const author = await findUser(db, id);
      if (author) roleById[id] = author.role || 'user';
    })
  );
  return roleById;
}

async function listComments({ db, user, payload }) {
  const catId = payload && payload.catId;
  if (!catId || typeof catId !== 'string') throw new ApiError('VALIDATION', 'err.cat.notFound');
  // 猫不存在/已删除时不能再读评论（与 addComment 一致），防止删猫后的孤儿评论外泄
  const cat = await findCat(db, catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const res = await db
    .collection(COMMENTS)
    .where({ catId, deleted: false })
    .orderBy('createdAt', 'desc')
    .limit(MAX_LIMIT)
    .get();
  const rows = res && res.data ? res.data : [];
  const roleById = await readAuthorRoles(db, rows);
  const comments = rows.map((c) => projectComment(c, user, roleById[c.userId] || null));
  return { comments };
}

async function addComment({ db, user, payload }) {
  const now = Date.now();
  if (!canComment(user, now)) throw new ApiError('MUTED', 'err.MUTED');

  const content = validateContent(payload.content);
  if (!content.ok) throw new ApiError('VALIDATION', 'err.comment.invalid');

  const catId = payload.catId;
  if (!catId || typeof catId !== 'string') throw new ApiError('VALIDATION', 'err.cat.notFound');
  // 只允许给「存在且已通过」的档案评论：否则可对任意 id / 待审 / 已删除的猫写脏评论
  const cat = await findCat(db, catId);
  if (!cat || cat.deleted || cat.status !== 'approved') {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }

  const doc = {
    catId,
    userId: user._id,
    nickname: user.nickname,
    content: content.value,
    deleted: false,
    createdAt: now,
  };
  const res = await db.collection(COMMENTS).add({ data: doc });
  return { comment: projectComment({ ...doc, _id: res._id }, user, user.role) };
}

async function deleteComment({ db, user, payload }) {
  const id = payload.id;
  if (!id || typeof id !== 'string') throw new ApiError('VALIDATION', 'err.comment.notFound');

  let comment = null;
  try {
    const res = await db.collection(COMMENTS).doc(id).get();
    comment = (res && res.data) || null;
  } catch (e) {
    comment = null;
  }
  if (!comment || comment.deleted) throw new ApiError('NOT_FOUND', 'err.comment.notFound');
  const author = await findUser(db, comment.userId);
  if (!canDeleteComment(user, comment, (author && author.role) || null)) {
    throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  }

  await db.collection(COMMENTS).doc(id).update({ data: { deleted: true } });
  return { deleted: true };
}

// 禁言：days=0 解除；admin 可禁言普通用户；owner 可禁言 admin
async function muteUser({ db, user, payload }) {
  if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

  const userId = payload.userId;
  if (!userId || typeof userId !== 'string') throw new ApiError('VALIDATION', 'err.user.notFound');

  let target = null;
  try {
    const res = await db.collection(USERS).doc(userId).get();
    target = (res && res.data) || null;
  } catch (e) {
    target = null;
  }
  if (!target) throw new ApiError('NOT_FOUND', 'err.user.notFound');
  // 设计 §2.3.2：禁言只对普通用户生效
  if (target.role !== 'user') throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

  const days = Number(payload.days) || 0;
  const mutedUntil = days > 0 ? Date.now() + days * 24 * 3600 * 1000 : null;
  await db.collection(USERS).doc(userId).update({ data: { mutedUntil } });
  return { userId, mutedUntil };
}

module.exports = { listComments, addComment, deleteComment, muteUser, projectComment };
