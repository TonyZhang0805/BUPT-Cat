const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken } = require('../../utils/api');
const { updateTabBar } = require('../../utils/tabbar');
const { keyForError } = require('../../utils/errors');
const { PLACEHOLDER, resolveCoverFileId, resolveTempUrls, displayNickname, cardLabels, decorateCards } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');
const { filterGroups: breedFilterGroups } = require('../../utils/breeds');
const filterUtil = require('../../utils/filter');

const TABS = ['xitucheng', 'shahe', 'memorial'];
const TAB_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe', memorial: 'tab.memorial' };

// 性别 / 绝育 / 领养三个固定组的筛选选项（品种组由 utils/breeds.js 生成）
const SEX_FILTERS = [
  { value: 'male', labelKey: 'filter.male' },
  { value: 'female', labelKey: 'filter.female' },
  { value: 'unknown', labelKey: 'filter.sexUnknown' },
];
const BOOL_FILTERS = [
  { value: 'yes', labelKey: 'filter.yes' },
  { value: 'no', labelKey: 'filter.no' },
];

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
    filter: t('filter.title'),
    reset: t('filter.reset'),
    done: t('filter.done'),
    loading: t('common.loading'),
  };
}

// 筛选面板：4 组 chips，品种组按大类分组（40 项含「未知」）
function buildFilterGroups(filters) {
  const active = filters || filterUtil.emptyFilters();
  const on = (group, value) => (active[group] || []).indexOf(value) >= 0;
  return [
    {
      key: 'sex',
      title: t('filter.sex'),
      options: SEX_FILTERS.map((item) => ({
        value: item.value,
        label: t(item.labelKey),
        active: on('sex', item.value),
      })),
    },
    {
      key: 'breed',
      title: t('filter.breed'),
      breedGroups: breedFilterGroups().map((group) => ({
        key: group.key,
        label: group.label,
        options: group.options.map((option) => {
          // 未知品种存 null，WXML 不能传 null → 用 sentinel
          const value = option.value || filterUtil.UNKNOWN_BREED;
          return { value, label: option.label, active: on('breed', value) };
        }),
      })),
      options: [],
    },
    {
      key: 'neutered',
      title: t('filter.neutered'),
      options: BOOL_FILTERS.map((item) => ({
        value: item.value,
        label: t(item.labelKey),
        active: on('neutered', item.value),
      })),
    },
    {
      key: 'adopted',
      title: t('filter.adopted'),
      options: BOOL_FILTERS.map((item) => ({
        value: item.value,
        label: t(item.labelKey),
        active: on('adopted', item.value),
      })),
    },
  ];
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
        const { user } = await callApi('getMe');
        app.globalData.user = user;
        return;
      } catch (e) {
        /* token 失效，继续走微信登录 */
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
    this.setData({ loading: true });
    try {
      const { cats } = await callApi('listCats', { tab, sort });
      if (seq !== this.loadSeq) return;
      const fileIds = cats.map((cat) => resolveCoverFileId(cat));
      const urlMap = await resolveTempUrls(fileIds);
      if (seq !== this.loadSeq) return;
      this.setData({ rawCats: cats || [], urlMap, loading: false });
      this.allCats = decorateCards(cats || [], urlMap);
      this.applyFilter();
    } catch (e) {
      if (seq !== this.loadSeq) return; // 过期请求的失败不要再 toast
      this.setData({ loading: false });
      wx.showToast({ title: t('err.network'), icon: 'none' });
    }
  },

  // 过滤永远基于「全量已渲染列表」this.allCats，不能拿上一次过滤结果再过滤：
  // 否则删掉搜索词后列表恢复不回来（曾出现「删空后只剩最后一次命中的猫」）。
  applyFilter() {
    const { search, activeTab, filters } = this.data;
    const source = this.allCats || decorateCards(this.data.rawCats || [], this.data.urlMap);
    const q = (search || '').trim();
    let list = q ? source.filter((cat) => (cat.name || '').indexOf(q) >= 0) : source.slice();
    list = filterUtil.applyFilters(list, filters);
    let emptyText;
    if (filterUtil.selectedCount(filters) > 0) emptyText = t('filter.empty');
    else if (q) emptyText = t('list.emptySearch', { q });
    else emptyText = activeTab === 'memorial' ? t('list.memorialEmpty') : t('list.empty');
    this.setData({ cats: list, emptyText });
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
    this.favSeqByCat = this.favSeqByCat || {};
    const seq = (this.favSeqByCat[catId] || 0) + 1;
    this.favSeqByCat[catId] = seq;
    try {
      const res = await callApi(action, { catId });
      if (seq !== this.favSeqByCat[catId]) return;
      this.applyFavoriteResult(catId, action === 'favorite', res && res.favoriteTotal);
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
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
