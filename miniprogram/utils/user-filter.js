// 用户管理页的搜索/角色筛选纯函数（F31/F32）。
//
// 关键字不区分大小写，匹配昵称、用户名、微信号（当前开放平台拿不到真实微信号，
// 服务端把 openid 作为 wechatId 下发，界面文案仍叫「微信号」）。
// 角色与关键字是叠加关系：先按角色筛，再按关键字匹配。

const ROLE_ALL = 'all';

function normalizeKeyword(keyword) {
  return String(keyword === undefined || keyword === null ? '' : keyword)
    .trim()
    .toLowerCase();
}

function matchFields(user) {
  if (!user) return [];
  return [user.nickname, user.username, user.wechatId, user.openid];
}

function matchesKeyword(user, keyword) {
  const q = normalizeKeyword(keyword);
  if (!q) return true;
  return matchFields(user).some(
    (field) => field !== undefined && field !== null && String(field).toLowerCase().indexOf(q) >= 0
  );
}

function matchesRole(user, role) {
  if (!role || role === ROLE_ALL) return true;
  return !!user && user.role === role;
}

function filterUsers(users, options) {
  const opts = options || {};
  return (users || []).filter(
    (user) => matchesRole(user, opts.role) && matchesKeyword(user, opts.keyword)
  );
}

module.exports = { ROLE_ALL, normalizeKeyword, matchesKeyword, matchesRole, filterUsers };
