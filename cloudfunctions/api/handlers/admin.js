'use strict';

const { ApiError } = require('../lib/respond');
const { isAdmin, isOwner } = require('../lib/auth');

const USERS = 'users';
const CONFIG = 'config';
const MAX_LIMIT = 100;

function projectUserRow(user) {
  return {
    _id: user._id,
    nickname: user.nickname || '',
    nicknameSet: !!user.nicknameSet,
    role: user.role || 'user',
    username: user.username || null,
    mutedUntil: user.mutedUntil || null,
    hasWechat: !!user.openid,
    // 绑定的微信身份标识（openid）。小程序平台拿不到用户真实微信号，
    // 这里是唯一可得、可用于区分账号的微信标识，仅管理员接口下发。
    wechatId: user.openid || '',
    createdAt: user.createdAt || 0,
  };
}

async function readConfig(db) {
  try {
    const res = await db.collection(CONFIG).doc('app').get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function findUser(db, id) {
  try {
    const res = await db.collection(USERS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 用户列表：admin 可看（用于禁言），角色/移交操作仅 owner
async function listUsers({ db, user }) {
  if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const res = await db.collection(USERS).orderBy('createdAt', 'asc').limit(MAX_LIMIT).get();
  const rows = (res && res.data ? res.data : []).map(projectUserRow);
  const config = await readConfig(db);
  return {
    users: rows,
    config: {
      ownerClaimed: !!(config && config.ownerClaimed),
      photoReviewRequired: !!(config && config.photoReviewRequired),
      aiEnabled: !!(config && config.aiEnabled),
    },
  };
}

// 任命/解除管理员：仅 owner；不能改 owner 自己的角色
async function setRole({ db, user, payload }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const target = await findUser(db, payload.userId);
  if (!target) throw new ApiError('NOT_FOUND', 'err.user.notFound');
  if (target.role === 'owner') throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  if (payload.role !== 'admin' && payload.role !== 'user') {
    throw new ApiError('VALIDATION', 'err.validation');
  }
  await db.collection(USERS).doc(target._id).update({ data: { role: payload.role } });
  return { user: projectUserRow({ ...target, role: payload.role }) };
}

// 移交创建者：仅 owner；本人降为 admin，config.ownerOpenid 同步
async function transferOwner({ db, user, payload }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const target = await findUser(db, payload.userId);
  if (!target) throw new ApiError('NOT_FOUND', 'err.user.notFound');
  if (target._id === user._id) throw new ApiError('VALIDATION', 'err.validation');

  await db.collection(USERS).doc(target._id).update({ data: { role: 'owner' } });
  await db.collection(USERS).doc(user._id).update({ data: { role: 'admin' } });
  await db.collection(CONFIG).doc('app').update({
    data: { ownerClaimed: true, ownerOpenid: target.openid || null },
  });
  return { transferredTo: target._id };
}

// 功能开关：仅 owner
async function updateConfig({ db, user, payload }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.FORBIDDEN');
  const data = {};
  if (payload.photoReviewRequired !== undefined) data.photoReviewRequired = !!payload.photoReviewRequired;
  if (payload.aiEnabled !== undefined) data.aiEnabled = !!payload.aiEnabled;
  if (!Object.keys(data).length) throw new ApiError('VALIDATION', 'err.validation');
  await db.collection(CONFIG).doc('app').update({ data });
  const config = await readConfig(db);
  return {
    config: {
      photoReviewRequired: !!(config && config.photoReviewRequired),
      aiEnabled: !!(config && config.aiEnabled),
    },
  };
}

// 联系方式：本人可改（设计 §5.1 contact）
async function updateContact({ db, user, payload }) {
  const contact = payload.contact || {};
  const data = {
    contact: {
      wechatOn: !!contact.wechatOn,
      wechat: typeof contact.wechat === 'string' ? contact.wechat.slice(0, 100) : '',
      phoneOn: !!contact.phoneOn,
      phone: typeof contact.phone === 'string' ? contact.phone.slice(0, 30) : '',
    },
  };
  await db.collection(USERS).doc(user._id).update({ data });
  return { contact: data.contact };
}

module.exports = { listUsers, setRole, transferOwner, updateConfig, updateContact, projectUserRow };
