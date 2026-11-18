const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveCoverFileId, resolveTempUrls, cardLabels, decorateCards } = require('../../utils/cats');
const { buildFilterGroups } = require('../../utils/filter-panel');
const { applyListQuery, emptyTextKey } = require('../../utils/cat-list');
const filterUtil = require('../../utils/filter');

// 与首页同一套 tab：西土城 / 沙河 / 纪念墙（F46）。搜索、筛选、排序也复用同一套纯函数。
const TABS = ['xitucheng', 'shahe', 'memorial'];
const TAB_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe', memorial: 'tab.memorial' };

function buildText() {
  return {
    title: t('fav.title'),
    loading: t('common.loading'),
    loginRequired: t('fav.loginRequired'),
    login: t('btn.login'),
    retry: t('common.retry'),
    tabs: TABS.map((tab) => t(TAB_KEYS[tab])),
    search: t('list.searchPlaceholder'),
    sorts: { newest: t('list.sort.newest'), likes: t('list.sort.likes') },
    filter: t('filter.title'),
    reset: t('filter.reset'),
    done: t('filter.done'),
  };
}

Page({
  data: {
    txt: {},
    labels: {},
    tabs: TABS,
    activeTab: 'xitucheng',
    sort: 'likes',
    search: '',
    rawCats: [],
    urlMap: {},
    cats: [],
    total: 0,
    totalLabel: '',
    emptyText: '',
    loading: false,
    loginRequired: false,
    error: '',
    // 搜索/筛选/排序：与首页共用 utils/filter-panel.js + utils/cat-list.js
    filters: filterUtil.emptyFilters(),
    filterGroups: [],
    filterVisible: false,
    filterBadge: 0,
  },

  onLoad() {
    this.refreshLang();
    if (!getToken()) {
      this.setData({ loginRequired: true });
      return;
    }
    this.load();
  },

  // 从详情页取消收藏后返回：onShow 重新拉列表，被取消的猫消失（F41）；
  // 搜索词 / 筛选 / 排序 / tab 都保留。
  onShow() {
    if (!this.loadedOnce) {
      this.loadedOnce = true;
      if (getToken()) this.refreshLang();
      return;
    }
    if (!getToken()) {
      this.setData({ loginRequired: true });
      return;
    }
    this.refreshLang();
    this.load();
  },

  refreshLang() {
    this.setData({
      txt: buildText(),
      labels: cardLabels(),
      totalLabel: t('fav.total', { n: this.data.total || 0 }),
      filterGroups: buildFilterGroups(this.data.filters),
      filterBadge: filterUtil.selectedCount(this.data.filters),
    });
    this.allCats = decorateCards(this.data.rawCats || [], this.data.urlMap);
    this.applyFilter();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  // 收藏变更前取消在途 load：旧快照可能仍包含刚取消的猫，晚到会覆盖本地状态，
  // 造成卡片「复活」或 total 重复 -1（评审 M1）。
  invalidateLoad() {
    this.loadSeq = (this.loadSeq || 0) + 1;
    if (this.data.loading) this.setData({ loading: false });
  },

  // 顶部总数是「全部校区」的有效收藏数（服务端 total）；列表由客户端按 tab/搜索/筛选收窄
  async load() {
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    this.setData({ loading: true, error: '' });
    try {
      const res = await callApi('listFavorites', { campus: 'all', sort: this.data.sort });
      if (seq !== this.loadSeq) return;
      const cats = (res && res.cats) || [];
      const urlMap = await resolveTempUrls(cats.map((cat) => resolveCoverFileId(cat)));
      if (seq !== this.loadSeq) return;
      const total = typeof res.total === 'number' ? res.total : cats.length;
      this.setData({
        rawCats: cats,
        urlMap,
        total,
        totalLabel: t('fav.total', { n: total }),
        loading: false,
        loginRequired: false,
      });
      this.allCats = decorateCards(cats, urlMap);
      this.applyFilter();
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.setData({ loading: false });
      if (e && e.code === 'UNAUTHORIZED') {
        this.setData({ loginRequired: true });
        return;
      }
      this.setData({ error: t(keyForError(e)) });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  onRetry() {
    this.load();
  },

  // 与首页同一套过滤：tab（纪念墙 = isInCatStar）→ 名字搜索 → 六组筛选
  applyFilter() {
    const { search, activeTab, filters } = this.data;
    const source = this.allCats || decorateCards(this.data.rawCats || [], this.data.urlMap);
    const cats = applyListQuery(source, { tab: activeTab, search, filters });
    const key = emptyTextKey({ tab: activeTab, search, filters, emptyKey: 'fav.empty' });
    const q = String(search || '').trim();
    const emptyText = key === 'list.emptySearch' ? t(key, { q }) : t(key);
    this.setData({ cats, emptyText });
  },

  onTabTap(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    this.setData({ activeTab: tab });
    this.applyFilter();
  },

  // 排序与首页一致：切到服务端重新取列表（likes / newest），搜索与筛选保留
  onSortTap(e) {
    const sort = e.currentTarget.dataset.sort;
    if (sort === this.data.sort) return;
    this.setData({ sort });
    this.load();
  },

  onSearch(e) {
    this.setData({ search: e.detail.value });
    this.applyFilter();
  },

  // ---- 筛选面板：与首页共用同一套选项与状态 ----
  openFilter() {
    this.setData({ filterVisible: true });
  },

  closeFilter() {
    this.setData({ filterVisible: false });
  },

  onFilterToggle(e) {
    const group = e.currentTarget.dataset.group;
    const value = e.currentTarget.dataset.value;
    if (!group || value === undefined || value === null) return;
    const filters = filterUtil.toggle(this.data.filters, group, value);
    this.setData({
      filters,
      filterGroups: buildFilterGroups(filters),
      filterBadge: filterUtil.selectedCount(filters),
    });
    this.applyFilter();
  },

  onFilterReset() {
    const filters = filterUtil.emptyFilters();
    this.setData({
      filters,
      filterGroups: buildFilterGroups(filters),
      filterBadge: 0,
    });
    this.applyFilter();
  },

  onFilterDone() {
    this.closeFilter();
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/index' });
  },

  onCardSelect(e) {
    const id = e.detail && e.detail.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/detail/index?id=${id}` });
  },

  // 收藏页取消收藏：请求成功立即从列表移除并刷新总数（F41）
  onCardFavorite(e) {
    this.changeFavorite(e.detail && e.detail.id, 'favorite');
  },

  onCardUnfavorite(e) {
    this.changeFavorite(e.detail && e.detail.id, 'unfavorite');
  },

  async changeFavorite(catId, action) {
    if (!catId) return;
    if (!getToken()) {
      wx.showToast({ title: t('fav.loginRequired'), icon: 'none' });
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    this.favBusyByCat = this.favBusyByCat || {};
    if (this.favBusyByCat[catId]) return;
    this.favBusyByCat[catId] = true;
    this.favSeqByCat = this.favSeqByCat || {};
    const seq = (this.favSeqByCat[catId] || 0) + 1;
    this.favSeqByCat[catId] = seq;
    this.invalidateLoad();
    try {
      const res = await callApi(action, { catId });
      if (seq !== this.favSeqByCat[catId]) return;
      if (action === 'unfavorite') {
        this.removeCard(catId);
      } else {
        const patch = (list) =>
          (list || []).map((cat) =>
            cat._id === catId ? Object.assign({}, cat, { myFavorited: true }) : cat
          );
        this.allCats = patch(this.allCats || []);
        this.setData({ rawCats: patch(this.data.rawCats || []) });
        this.applyFilter();
      }
      // 本地先更新（立即消失/变实心），再以服务端快照校准 total 与列表
      this.load();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    } finally {
      this.favBusyByCat[catId] = false;
    }
  },

  removeCard(catId) {
    this.allCats = (this.allCats || []).filter((cat) => cat._id !== catId);
    const total = Math.max(0, (this.data.total || 0) - 1);
    this.setData({
      rawCats: (this.data.rawCats || []).filter((cat) => cat._id !== catId),
      total,
      totalLabel: t('fav.total', { n: total }),
    });
    this.applyFilter();
  },

  // 点赞 / 取消赞：与首页一致
  onCardLike(e) {
    this.changeLike(e.detail && e.detail.id, 'like');
  },

  onCardUnlike(e) {
    this.changeLike(e.detail && e.detail.id, 'unlike');
  },

  async changeLike(catId, action) {
    if (!catId) return;
    if (!getToken()) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    this.likeSeqByCat = this.likeSeqByCat || {};
    const seq = (this.likeSeqByCat[catId] || 0) + 1;
    this.likeSeqByCat[catId] = seq;
    // 与取消收藏一致：点赞期间作废在途列表刷新，避免旧快照覆盖计数
    this.invalidateLoad();
    try {
      const res = await callApi(action, { catId });
      if (seq !== this.likeSeqByCat[catId]) return;
      const patch = (list) =>
        (list || []).map((cat) =>
          cat._id === catId ? Object.assign({}, cat, { myLikeCount: res.count, likeTotal: res.likeTotal }) : cat
        );
      this.allCats = patch(this.allCats || []);
      this.setData({ rawCats: patch(this.data.rawCats || []) });
      this.applyFilter();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  async onPullDownRefresh() {
    try {
      if (getToken()) await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
