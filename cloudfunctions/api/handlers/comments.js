'use strict';

const { ApiError } = require('../lib/respond');
const { canComment, validateContent, canDeleteComment } = require('../lib/comments-util');
const { isAdmin } = require('../lib/auth');

const COMMENTS = 'comments';
const USERS = 'users';
const MAX_LIMIT = 100;

function projectComment(comment, user) {
  const out = {
    _id: comment._id,
    catId: comment.catId,
    nickname: comment.nickname,
    content: comment.content,
    createdAt: comment.createdAt,
  };
  // 只有自己能拿到"可删"标记，前端据此显示删除入口
  if (canDeleteComment(user, comment)) out.canDelete = true;
  return out;
}

async function listComments({ db, user, payload }) {
  const catId = payload.catId;
  if (!catId || typeof catId !== 'string') throw new ApiError('VALIDATION', 'err.cat.notFound');

  const res = await db
    .collection(COMMENTS)
    .where({ catId, deleted: false })
    .orderBy('createdAt', 'desc')
    .limit(MAX_LIMIT)
    .get();
  const comments = (res && res.data ? res.data : []).map((c) => projectComment(c, user));
  return { comments };
}

async function addComment({ db, user, payload }) {
  const now = Date.now();
  if (!canComment(user, now)) throw new ApiError('MUTED', 'err.MUTED');

  const content = validateContent(payload.content);
  if (!content.ok) throw new ApiError('VALIDATION', 'err.comment.invalid');

  const catId = payload.catId;
  if (!catId || typeof catId !== 'string') throw new ApiError('VALIDATION', 'err.cat.notFound');

  const doc = {
    catId,
    userId: user._id,
    nickname: user.nickname,
    content: content.value,
    deleted: false,
    createdAt: now,
  };
  const res = await db.collection(COMMENTS).add({ data: doc });
  return { comment: projectComment({ ...doc, _id: res._id }, user) };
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
  if (!canDeleteComment(user, comment)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

  await db.collection(COMMENTS).doc(id).update({ data: { deleted: true } });
  return { deleted: true };
}

// 禁言：days=0 解除；admin 可禁言普通用户；owner 可禁言 admin
async function muteUser({ db, user, payload }) {
  if (!isAdmin(user.role)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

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
  if (target.role === 'owner') throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  if (target.role === 'admin' && user.role !== 'owner') throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');

  const days = Number(payload.days) || 0;
  const mutedUntil = days > 0 ? Date.now() + days * 24 * 3600 * 1000 : null;
  await db.collection(USERS).doc(userId).update({ data: { mutedUntil } });
  return { userId, mutedUntil };
}

module.exports = { listComments, addComment, deleteComment, muteUser, projectComment };
