const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken } = require('../../utils/api');
const { updateTabBar } = require('../../utils/tabbar');
const { keyForError } = require('../../utils/errors');
const { PLACEHOLDER, resolveCoverFileId, resolveTempUrls, displayNickname } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');

const TABS = ['xitucheng', 'shahe', 'memorial'];
const TAB_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe', memorial: 'tab.memorial' };

function buildLabels() {
  return {
    inCatStar: t('cat.inCatStar'),
    neutered: t('cat.neutered'),
    notNeutered: t('cat.notNeutered'),
    adopted: t('cat.adopted'),
    notAdopted: t('cat.notAdopted'),
    like: t('cat.likes', { n: 0 }),
  };
}

function buildText() {
  return {
    title: t('list.title'),
    search: t('list.searchPlaceholder'),
    tabs: TABS.map((tab) => t(TAB_KEYS[tab])),
    sorts: { newest: t('list.sort.newest'), likes: t('list.sort.likes') },
    addCat: t('btn.addCat'),
  };
}

// 卡片派生文案在这里统一生成：切换语言时重新跑一遍即可
function decorate(cats, urlMap) {
  return (cats || []).map((cat) => {
    const coverFileId = resolveCoverFileId(cat);
    const coverPhoto = (cat.photos || []).filter((p) => p && p.fileId === coverFileId)[0] || null;
    return {
      ...cat,
      coverUrl: (coverFileId && urlMap[coverFileId]) || PLACEHOLDER,
      uploaderNickname: displayNickname(
        coverPhoto && coverPhoto.uploaderNickname ? coverPhoto.uploaderNickname : null
      ),
      birthLabel:
        cat.birthYear && cat.birthMonth ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth }) : '',
      likeTotal: cat.likeTotal || 0,
      myLikeCount: cat.myLikeCount || 0,
      tagLabels: (cat.personalityTags || []).map((key) => tagLabel(key)),
    };
  });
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
    this.setData({ txt: buildText(), labels: buildLabels() });
    if (this.data.rawCats && this.data.rawCats.length) {
      this.allCats = decorate(this.data.rawCats, this.data.urlMap);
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
      this.allCats = decorate(cats || [], urlMap);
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
    const { search, activeTab } = this.data;
    const source = this.allCats || decorate(this.data.rawCats || [], this.data.urlMap);
    const q = (search || '').trim();
    const list = q ? source.filter((cat) => (cat.name || '').indexOf(q) >= 0) : source.slice();
    let emptyText = activeTab === 'memorial' ? t('list.memorialEmpty') : t('list.empty');
    if (q) emptyText = t('list.emptySearch', { q });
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
  // 下拉刷新：重新拉当前 tab 的列表（保留搜索词与排序）
  async onPullDownRefresh() {
    try {
      await this.loadCats();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
