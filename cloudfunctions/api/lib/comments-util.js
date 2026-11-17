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

// 删除权限（owner 2026-11-17 收紧）：
// - 自己的评论：可删
// - owner（总管理员）：可删任何人
// - admin（普通管理员）：只能删普通用户的评论，不能删其他管理员 / owner 的
// - 普通用户：只能删自己的
// authorRole 是评论作者的角色（查不到作者时传 null → admin 保守不删）；
// 种子评论的作者是虚构 userId（users 里没有对应文档），按「普通用户内容」处理，
// 否则管理员在演示时删不掉任何一条种子评论，看起来像权限坏了。
function canDeleteComment(user, comment, authorRole) {
  if (!user || !comment) return false;
  if (comment.userId === user._id) return true;
  if (user.role === 'owner') return true;
  if (user.role === 'admin') return authorRole === 'user' || (comment.seeded === true && authorRole === null);
  return false;
}

module.exports = { MAX_LENGTH, canComment, validateContent, canDeleteComment, isAdmin };
