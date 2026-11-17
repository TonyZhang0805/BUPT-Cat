// 列表查询纯函数（首页 + 我的收藏共用）：校区/纪念墙 tab → 搜索 → 筛选。
//
// 抽取原因：owner 要求收藏页的「搜索、筛选、排序逻辑和首页完全一样」。
// 把这段逻辑集中到一处，两个页面都调用它，后续新增筛选项不会出现两套行为。
// 排序不在这里做：首页与收藏页都由服务端按 sort 参数排序（likes/newest），
// 与分页/上限口径保持一致。
const filterUtil = require('./filter');

function normalizedQuery(search) {
  return String(search || '').trim();
}
// 单只猫是否属于当前 tab：纪念墙 = isInCatStar；校区 tab = campus 相同；all/缺省 = 全部
function inTab(cat, tab) {
  if (!cat) return false;
  if (tab === 'memorial') return !!cat.isInCatStar;
  if (!tab || tab === 'all') return true;
  return cat.campus === tab;
}

// 依次叠加 tab、搜索、筛选（组内 OR、组间 AND）；不修改入参
function applyListQuery(cats, options) {
  const opts = options || {};
  const q = normalizedQuery(opts.search);
  let list = (cats || []).filter((cat) => inTab(cat, opts.tab));
  if (q) {
    // 与「我的提交 / 审核中心 / 用户管理」一致：搜索不区分大小写
    const needle = q.toLowerCase();
    list = list.filter((cat) => String(cat.name || '').toLowerCase().indexOf(needle) >= 0);
  }
  return filterUtil.applyFilters(list, opts.filters);
}

// 列表空态文案 key（页面再交给 t()）：筛选优先 → 搜索 → 纪念墙 → 页面默认
function emptyTextKey(options) {
  const opts = options || {};
  const q = normalizedQuery(opts.search);
  if (filterUtil.selectedCount(opts.filters) > 0) return 'filter.empty';
  if (q) return 'list.emptySearch';
  if (opts.tab === 'memorial') return 'list.memorialEmpty';
  return opts.emptyKey || 'list.empty';
}

module.exports = { applyListQuery, emptyTextKey, inTab, normalizedQuery };
