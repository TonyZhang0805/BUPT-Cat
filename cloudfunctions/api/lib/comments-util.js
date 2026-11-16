'use strict';

// 评论相关纯逻辑

const MAX_LENGTH = 200;

function isAdmin(role) {
  return role === 'admin' || role === 'owner';
}

// 禁言判定：管理员/owner 不受影响；mutedUntil 未到期则不能评论
function canComment(user, now) {
  if (!user) return false;
  if (isAdmin(user.role)) return true;
  const until = user.mutedUntil || 0;
  return until <= now;
}

// 内容校验：去首尾空白后 1–200 字
function validateContent(raw) {
  if (typeof raw !== 'string') return { ok: false, value: '' };
  const value = raw.trim();
  if (!value || value.length > MAX_LENGTH) return { ok: false, value };
  return { ok: true, value };
}

function canDeleteComment(user, comment) {
  if (!user || !comment) return false;
  if (isAdmin(user.role)) return true;
  return comment.userId === user._id;
}

module.exports = { MAX_LENGTH, canComment, validateContent, canDeleteComment, isAdmin };
