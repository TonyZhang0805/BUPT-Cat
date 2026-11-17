'use strict';

// 数据看板 action（PRD §5.1 / §5.4）：公开，无需登录。
// 分页取全量后在 lib/stats 里计算；聚合口径全部集中在 lib/stats.js。

const { buildStats } = require('../lib/stats');

// payload.campus ∈ 'all' | 'xitucheng' | 'shahe'（缺省 all）
async function getStats({ db, payload }) {
  const p = payload || {};
  const scope = p.campus !== undefined && p.campus !== null ? p.campus : p.scope;
  return buildStats(db, { scope });
}

module.exports = { getStats };
