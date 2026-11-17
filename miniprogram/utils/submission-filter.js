// 「我的提交」与「审核中心」共用的搜索/筛选纯函数。
//
// 规则与首页筛选保持一致：关键字匹配 + 维度筛选叠加（维度内单选，页面用 chips 呈现）。
// 审核中心的 status 固定 pending，不传 status 即可。

function normalizeKeyword(value) {
  return String(value || '').trim().toLowerCase();
}

function matchesKeyword(item, keyword) {
  const q = normalizeKeyword(keyword);
  if (!q) return true;
  const haystack = [item && item.catName, item && item.submitterName, item && item.catId]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.indexOf(q) >= 0;
}

// options: { keyword, type, status, submitterId }
// type/status 为空或 'all' 表示不过滤；submitterId 为空/'all' 表示不过滤
function filterSubmissions(items, options) {
  const opts = options || {};
  return (items || []).filter((item) => {
    if (!item) return false;
    if (!matchesKeyword(item, opts.keyword)) return false;
    if (opts.type && opts.type !== 'all' && item.type !== opts.type) return false;
    if (opts.status && opts.status !== 'all' && item.status !== opts.status) return false;
    // 历史条目可能没有提交人 id：统一归成 'unknown'，与审核中心的「未知」chip 对齐
    const submitterId = item.submitterId || 'unknown';
    if (opts.submitterId && opts.submitterId !== 'all' && submitterId !== opts.submitterId) return false;
    return true;
  });
}

function isFiltering(options) {
  const opts = options || {};
  return !!(
    normalizeKeyword(opts.keyword) ||
    (opts.type && opts.type !== 'all') ||
    (opts.status && opts.status !== 'all') ||
    (opts.submitterId && opts.submitterId !== 'all')
  );
}

module.exports = { normalizeKeyword, matchesKeyword, filterSubmissions, isFiltering };
