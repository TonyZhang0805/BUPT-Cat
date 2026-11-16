const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken } = require('../../utils/api');
const { updateTabBar } = require('../../utils/tabbar');
const { PLACEHOLDER, resolveCoverFileId, resolveTempUrls } = require('../../utils/cats');

const TABS = ['xitucheng', 'shahe', 'memorial'];
const SORTS = ['newest', 'likes'];
const TAB_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe', memorial: 'tab.memorial' };

function buildLabels() {
  return {
    inCatStar: t('cat.inCatStar'),
    neutered: t('cat.neutered'),
    adopted: t('cat.adopted'),
  };
}

function buildText() {
  return {
    title: t('list.title'),
    search: t('list.searchPlaceholder'),
    tabs: TABS.map((tab) => t(TAB_KEYS[tab])),
    sorts: { newest: t('list.sort.newest'), likes: t('list.sort.likes') },
    empty: t('list.empty'),
    memorialEmpty: t('list.memorialEmpty'),
    emptySearch: null,
    addCat: t('btn.addCat'),
  };
}

Page({
  data: {
    txt: {},
    labels: {},
    tabs: TABS,
    activeTab: 'xitucheng',
    sort: 'newest',
    search: '',
    allCats: [],
    cats: [],
    loading: false,
    emptyText: '',
  },

  onLoad() {
    this.refreshLang();
    this.ensureLogin().then(() => this.loadCats());
  },

  onShow() {
    if (this.loadedOnce) this.loadCats();
    this.loadedOnce = true;
  },

  async ensureLogin() {
    const app = getApp();
    if (getToken()) {
      try {
        const { user } = await callApi('getMe');
        app.globalData.user = user;
        return;
      } catch (e) {
        /* 继续走微信登录 */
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
    const txt = buildText();
    txt.emptySearchTemplate = t('list.emptySearch');
    this.setData({ txt, labels: buildLabels() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    updateTabBar();
    this.applyFilter();
  },

  async loadCats() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const { cats } = await callApi('listCats', { tab: this.data.activeTab, sort: this.data.sort });
      const fileIds = cats.map((cat) => resolveCoverFileId(cat));
      const urlMap = await resolveTempUrls(fileIds);
      const decorated = cats.map((cat, i) => {
        const fileId = fileIds[i];
        return {
          ...cat,
          coverUrl: (fileId && urlMap[fileId]) || PLACEHOLDER,
          uploaderNickname: (cat.photos && cat.photos[0] && cat.photos[0].uploaderNickname) || null,
          birthLabel:
            cat.birthYear && cat.birthMonth ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth }) : '',
          likeLabel: t('cat.likes', { n: cat.likeTotal || 0 }),
        };
      });
      this.setData({ allCats: decorated, loading: false });
      this.applyFilter();
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: t('err.network'), icon: 'none' });
    }
  },

  applyFilter() {
    const { allCats, search, activeTab } = this.data;
    const q = (search || '').trim();
    const list = q ? allCats.filter((cat) => (cat.name || '').indexOf(q) >= 0) : allCats;
    let emptyText = activeTab === 'memorial' ? t('list.memorialEmpty') : t('list.empty');
    if (q) emptyText = t('list.emptySearch', { q });
    this.setData({ cats: list, emptyText });
  },

  onTabTap(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    this.setData({ activeTab: tab, allCats: [], cats: [] });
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

  onCardSelect(e) {
    const id = e.detail && e.detail.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/detail/index?id=${id}` });
  },

  goAddCat() {
    wx.navigateTo({ url: '/pages/submit/index' });
  },
});
