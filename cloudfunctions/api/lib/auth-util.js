'use strict';

const crypto = require('crypto');

const DEFAULT_NICKNAME_PREFIX = '铲屎官_';

function hashPassword(password, salt) {
  return crypto.createHash('sha256').update(`${salt}${password}`).digest('hex');
}

function randomSalt() {
  return crypto.randomBytes(8).toString('hex');
}

function randomToken() {
  return crypto.randomBytes(16).toString('hex');
}

// 账号：3-20 位，字母/数字/下划线，转小写；非法返回 null
function validateUsername(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(name)) return null;
  return name;
}

// 密码：至少 6 位（作业场景不强制复杂度）
function validatePassword(raw) {
  if (typeof raw !== 'string') return null;
  if (raw.length < 6 || raw.length > 64) return null;
  return raw;
}

function defaultNickname() {
  return DEFAULT_NICKNAME_PREFIX + Math.floor(1000 + Math.random() * 9000);
}

// 用户返回体白名单：绝不带 openid / passwordHash / salt / sessionToken
function projectUser(user) {
  if (!user) return null;
  const nickname = user.nickname && String(user.nickname).trim() ? user.nickname : defaultNickname();
  return {
    _id: user._id,
    username: user.username || null,
    nickname,
    nicknameSet: !!user.nicknameSet,
    avatarUrl: user.avatarUrl || '',
    role: user.role || 'user',
    mutedUntil: user.mutedUntil || null,
    contact: user.contact || { wechatOn: false, wechat: '', phoneOn: false, phone: '' },
    hasWechat: !!user.openid,
    hasPassword: !!(user.passwordHash && user.username),
    createdAt: user.createdAt || 0,
  };
}

function newUserDoc({ openid = null, username = null, passwordHash = null, salt = null, role = 'user', nickname = null }) {
  return {
    openid,
    username,
    passwordHash,
    salt,
    nickname: nickname || defaultNickname(),
    nicknameSet: false,
    avatarUrl: '',
    role,
    mutedUntil: null,
    contact: { wechatOn: false, wechat: '', phoneOn: false, phone: '' },
    sessionToken: randomToken(),
    createdAt: Date.now(),
  };
}

module.exports = {
  DEFAULT_NICKNAME_PREFIX,
  hashPassword,
  randomSalt,
  randomToken,
  validateUsername,
  validatePassword,
  defaultNickname,
  projectUser,
  newUserDoc,
};
