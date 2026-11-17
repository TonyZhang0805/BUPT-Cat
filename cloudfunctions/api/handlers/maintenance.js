'use strict';

// owner 维护 action（PRD §5.1 / §7）：ensureCollections —— 幂等创建缺失集合。
// 云函数部署后由 owner 在「用户管理 → 配置」手动触发；新集合权限保持「所有用户不可读写」。

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const { ensureCollections: createMissingCollections } = require('../lib/bootstrap');

async function ensureCollections({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');
  return createMissingCollections(db);
}

module.exports = { ensureCollections };
