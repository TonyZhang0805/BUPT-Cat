const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveCoverFileId, resolveTempUrls, cardLabels, decorateCards } = require('../../utils/cats');

const CAMPUS_TABS = ['xitucheng', 'shahe'];
const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

function buildText() {
  return {
    title: t('fav.title'),
    empty: t('fav.empty'),
    loading: t('common.loading'),
    loginRequired: t('fav.loginRequired'),
    login: t('btn.login'),
    retry: t('common.retry'),
    tabs: CAMPUS_TABS.map((tab) => t(CAMPUS_KEYS[tab])),
  };
}

Page({
  data: {
    txt: {},
    labels: {},
    tabs: CAMPUS_TABS,
    activeCampus: 'xitucheng',
    rawCats: [],
    urlMap: {},
    cats: [],
    total: 0,
    totalLabel: '',
    loading: false,
    loginRequired: false,
    error: '',
  },

  onLoad() {
    this.refreshLang();
    if (!getToken()) {
      this.setData({ loginRequired: true });
      return;
    }
    this.load();
  },

  // 从详情页取消收藏后返回：onShow 重新拉列表，被取消的猫消失（F41）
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
    });
    this.allCats = decorateCards(this.data.rawCats || [], this.data.urlMap);
    this.applyCampus();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  // 顶部总数是「全部校区」的有效收藏数（服务端 total），列表按校区客户端切换
  async load() {
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    this.setData({ loading: true, error: '' });
    try {
      const res = await callApi('listFavorites', { campus: 'all' });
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
      this.applyCampus();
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

  applyCampus() {
    const campus = this.data.activeCampus;
    const list = (this.allCats || []).filter((cat) => cat.campus === campus);
    this.setData({ cats: list });
  },

  onCampusTap(e) {
    const campus = e.currentTarget.dataset.campus;
    if (!campus || campus === this.data.activeCampus) return;
    this.setData({ activeCampus: campus });
    this.applyCampus();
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
    this.favSeqByCat = this.favSeqByCat || {};
    const seq = (this.favSeqByCat[catId] || 0) + 1;
    this.favSeqByCat[catId] = seq;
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
        this.applyCampus();
      }
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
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
    this.applyCampus();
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
    try {
      const res = await callApi(action, { catId });
      if (seq !== this.likeSeqByCat[catId]) return;
      const patch = (list) =>
        (list || []).map((cat) =>
          cat._id === catId ? Object.assign({}, cat, { myLikeCount: res.count, likeTotal: res.likeTotal }) : cat
        );
      this.allCats = patch(this.allCats || []);
      this.setData({ rawCats: patch(this.data.rawCats || []) });
      this.applyCampus();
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
