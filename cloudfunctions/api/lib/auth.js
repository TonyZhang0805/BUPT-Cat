'use strict';

const { ApiError } = require('./respond');

// token → user。无效 token / 查不到用户一律 UNAUTHORIZED（不区分，避免oracle）。
async function requireUser(db, token) {
  if (!token || typeof token !== 'string') {
    throw new ApiError('UNAUTHORIZED', 'err.unauthorized');
  }
  const res = await db.collection('users').where({ sessionToken: token }).limit(1).get();
  const user = res && Array.isArray(res.data) ? res.data[0] : null;
  if (!user) {
    throw new ApiError('UNAUTHORIZED', 'err.unauthorized');
  }
  return user;
}

function isAdmin(user) {
  return !!user && (user.role === 'admin' || user.role === 'owner');
}

function isOwner(user) {
  return !!user && user.role === 'owner';
}

module.exports = { requireUser, isAdmin, isOwner };
