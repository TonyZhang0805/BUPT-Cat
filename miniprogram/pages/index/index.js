const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken, clearToken } = require('../../utils/api');
const { updateTabBar, syncTabBarVisibility } = require('../../utils/tabbar');
const { checkTabAuth } = require('../../utils/auth-guard');
const { keyForError } = require('../../utils/errors');
const { resolveCoverFileId, resolveTempUrls, cardLabels, decorateCards } = require('../../utils/cats');
const { buildFilterGroups } = require('../../utils/filter-panel');
const { applyListQuery, emptyTextKey } = require('../../utils/cat-list');
const filterUtil = require('../../utils/filter');

const TABS = ['xitucheng', 'shahe', 'memorial'];
const TAB_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe', memorial: 'tab.memorial' };

function buildLabels() {
  return cardLabels();
}

function buildText() {
  return {
    title: t('list.title'),
    search: t('list.searchPlaceholder'),
    tabs: TABS.map((tab) => t(TAB_KEYS[tab])),
    sorts: { newest: t('list.sort.newest'), likes: t('list.sort.likes') },
    addCat: t('btn.addCat'),
    retry: t('common.retry'),
    filter: t('filter.title'),
    reset: t('filter.reset'),
    done: t('filter.done'),
    loading: t('common.loading'),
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
    loading: false,
    loadError: '',
    emptyText: '',
    // 筛选（F30）：组内 OR、组间 AND，与搜索/校区 tab/排序叠加
    filters: filterUtil.emptyFilters(),
    filterGroups: [],
    filterVisible: false,
    filterBadge: 0,
  },

  onLoad() {
    this.refreshLang();
    this.ensureLogin().then(() => this.loadCats());
  },

  onShow() {
    // 主动退出后不允许再进 tab 页；首次启动无 token 时允许静默登录
    if (!checkTabAuth()) return;
    // tab 页始终显示底部 tabBar：从「我的」未登录态（tabBar 被收起）登录后 reLaunch 回来要恢复
    syncTabBarVisibility(true);
    if (this.loadedOnce) {
      this.refreshLang();
      this.loadCats();
    }
    this.loadedOnce = true;
  },

  // 启动静默登录：有 token 先校验；主动退出过（skipAutoLogin）则不再自动登录
  async ensureLogin() {
    const app = getApp();
    try {
      if (wx.getStorageSync('skipAutoLogin') === '1') return;
    } catch (e) {
      /* ignore */
    }
    if (getToken()) {
      try {
        // 不让 api.js 直接 reLaunch 登录页：这里失败后还要静默登录自愈
        const { user } = await callApi('getMe', undefined, { suppressAuthRedirect: true });
        app.globalData.user = user;
        return;
      } catch (e) {
        // 只有 token 失效才清 token 并走微信静默登录；网络/服务异常直接返回。
        // 否则网络抖动一次会把密码账号静默换成微信新建的空账号（身份丢失）。
        if (!e || e.code !== 'UNAUTHORIZED') return;
        clearToken();
        // 密码账号不能在 token 失效后被微信静默登录成另一个账号。
        let method = '';
        try {
          method = wx.getStorageSync('lastAuthMethod') || '';
        } catch (e2) {
          method = '';
        }
        if (method === 'password') {
          wx.reLaunch({ url: '/pages/login/index' });
          return;
        }
      }
    }
    try {
      const { token, user, claimedOwner } = await callApi('login');
      setToken(token);
      app.globalData.user = user;
      if (claimedOwner) wx.showToast({ title: t('login.ownerClaimed'), icon: 'none' });
    } catch (e) {
      console.error('[index] 静默登录失败', e);
    }
  },

  refreshLang() {
    this.setData({
      txt: buildText(),
      labels: buildLabels(),
      filterGroups: buildFilterGroups(this.data.filters),
      filterBadge: filterUtil.selectedCount(this.data.filters),
    });
    if (this.data.rawCats && this.data.rawCats.length) {
      this.allCats = decorateCards(this.data.rawCats, this.data.urlMap);
      this.applyFilter();
    }
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    updateTabBar();
  },

  async loadCats() {
    // 切 tab / 切排序可能并发请求：用序号只让最后一次请求的结果落地
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    const tab = this.data.activeTab;
    const sort = this.data.sort;
    this.catsLoading = true;
    this.setData({ loading: true, loadError: '' });
    try {
      const { cats } = await callApi('listCats', { tab, sort });
      if (seq !== this.loadSeq) return;
      const fileIds = cats.map((cat) => resolveCoverFileId(cat));
      const urlMap = await resolveTempUrls(fileIds);
      if (seq !== this.loadSeq) return;
      this.setData({ rawCats: cats || [], urlMap, loading: false, loadError: '' });
      this.allCats = decorateCards(cats || [], urlMap);
      this.applyFilter();
    } catch (e) {
      if (seq !== this.loadSeq) return; // 过期请求的失败不要再 toast
      this.setData({ loading: false, loadError: t(keyForError(e)) });
      // 失败也要按当前 tab/搜索/筛选重算空态文案，避免沿用别的 tab 的旧空态
      this.applyFilter();
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    } finally {
      if (seq === this.loadSeq) this.catsLoading = false;
    }
  },

  // 过滤永远基于「全量已渲染列表」this.allCats，不能拿上一次过滤结果再过滤：
  // 否则删掉搜索词后列表恢复不回来（曾出现「删空后只剩最后一次命中的猫」）。
  applyFilter() {
    const { search, activeTab, filters } = this.data;
    const source = this.allCats || decorateCards(this.data.rawCats || [], this.data.urlMap);
    const cats = applyListQuery(source, { tab: activeTab, search, filters });
    const key = emptyTextKey({ tab: activeTab, search, filters });
    const q = String(search || '').trim();
    const emptyText = key === 'list.emptySearch' ? t(key, { q }) : t(key);
    this.setData({ cats, emptyText });
  },

  onTabTap(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    this.allCats = [];
    this.setData({ activeTab: tab, rawCats: [], cats: [] });
    this.loadCats();
  },

  onSortTap(e) {
    const sort = e.currentTarget.dataset.sort;
    if (sort === this.data.sort) return;
    this.setData({ sort });
    this.loadCats();
  },

  onSearch(e) {
    this.setData({ search: e.detail.value });
    this.applyFilter();
  },

  // ---- 筛选面板（F30）----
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

  // 点赞 / 取消赞（列表页也能操作）：后端并发控制 + 个人计数上限，前端只同步结果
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
    // 同一只猫连点：只应用最后一次请求的响应
    this.likeSeqByCat = this.likeSeqByCat || {};
    const seq = (this.likeSeqByCat[catId] || 0) + 1;
    this.likeSeqByCat[catId] = seq;
    try {
      const res = await callApi(action, { catId });
      if (seq !== this.likeSeqByCat[catId]) return;
      this.applyLikeResult(catId, res.count, res.likeTotal);
      // 列表刷新与点赞并发：旧快照返回时会覆盖刚应用的计数 → 作废后重拉
      if (this.catsLoading) this.loadCats();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 三处数据都要同步：rawCats（重新 decorate 用）、allCats（过滤源）、cats（当前渲染）
  applyLikeResult(catId, myLikeCount, likeTotal) {
    const patch = (list) =>
      (list || []).map((cat) => (cat._id === catId ? Object.assign({}, cat, { myLikeCount, likeTotal }) : cat));
    this.allCats = patch(this.allCats || []);
    this.setData({ rawCats: patch(this.data.rawCats || []), cats: patch(this.data.cats || []) });
  },

  // 收藏 / 取消收藏（F39）：未登录跳登录；以服务端返回为准，连点只应用最后一次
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
    // 收藏是 toggle：请求中忽略连点，否则两次都按旧状态发同向请求，第二次等于没点
    this.favBusyByCat = this.favBusyByCat || {};
    if (this.favBusyByCat[catId]) return;
    this.favBusyByCat[catId] = true;
    this.favSeqByCat = this.favSeqByCat || {};
    const seq = (this.favSeqByCat[catId] || 0) + 1;
    this.favSeqByCat[catId] = seq;
    try {
      const res = await callApi(action, { catId });
      if (seq !== this.favSeqByCat[catId]) return;
      this.applyFavoriteResult(catId, action === 'favorite', res && res.favoriteTotal);
      if (this.catsLoading) this.loadCats();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    } finally {
      this.favBusyByCat[catId] = false;
    }
  },

  applyFavoriteResult(catId, myFavorited, favoriteTotal) {
    const patch = (list) =>
      (list || []).map((cat) =>
        cat._id === catId
          ? Object.assign({}, cat, {
              myFavorited,
              favoriteTotal:
                typeof favoriteTotal === 'number' ? favoriteTotal : cat.favoriteTotal || 0,
            })
          : cat
      );
    this.allCats = patch(this.allCats || []);
    this.setData({ rawCats: patch(this.data.rawCats || []), cats: patch(this.data.cats || []) });
  },

  onCardSelect(e) {
    const id = e.detail && e.detail.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/detail/index?id=${id}` });
  },

  goAddCat() {
    // 未登录先进登录页，否则表单里填完再被 reLaunch，内容全丢
    if (!getToken()) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    wx.navigateTo({ url: '/pages/submit/index' });
  },
  // 下拉刷新：重新拉当前 tab 的列表（保留搜索词、排序与筛选）
  async onPullDownRefresh() {
    try {
      await this.loadCats();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
