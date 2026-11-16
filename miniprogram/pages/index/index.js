// 列表页骨架（Task 2b）：3 条假数据，只为验证 nav-bar / 语言切换 / cat-card 布局。
// Task 5 接真数据（listCats）后本文件会被重写。
const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken } = require('../../utils/api');
const { updateTabBar } = require('../../utils/tabbar');

const PLACEHOLDER = '/images/cat-placeholder.png';

const FAKE_CATS = [
  {
    _id: 'fake-1',
    name: '橘座',
    sex: 'male',
    birthYear: 2021,
    birthMonth: 5,
    likeTotal: 12,
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    uploaderNickname: 'JoyLeLe',
    coverUrl: PLACEHOLDER,
  },
  {
    _id: 'fake-2',
    name: '小灰',
    sex: 'female',
    birthYear: 2022,
    birthMonth: 9,
    likeTotal: 7,
    isNeutered: false,
    isAdopted: true,
    isInCatStar: false,
    uploaderNickname: null,
    coverUrl: PLACEHOLDER,
  },
  {
    _id: 'fake-3',
    name: '大白',
    sex: null,
    birthYear: null,
    birthMonth: null,
    likeTotal: 3,
    isNeutered: true,
    isAdopted: false,
    isInCatStar: true,
    uploaderNickname: '铲屎官_0001',
    coverUrl: PLACEHOLDER,
  },
];

function buildLabels() {
  return {
    inCatStar: t('cat.inCatStar'),
    neutered: t('cat.neutered'),
    adopted: t('cat.adopted'),
  };
}

function decorate(cats) {
  return cats.map((cat) => ({
    ...cat,
    birthLabel:
      cat.birthYear && cat.birthMonth
        ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth })
        : '',
    likeLabel: t('cat.likes', { n: cat.likeTotal || 0 }),
  }));
}

Page({
  data: {
    cats: [],
    labels: {},
  },

  onLoad() {
    this.refreshLang();
    this.ensureLogin();
  },

  // 启动静默登录：有 token 先校验，没有就直接微信登录（首个用户自动成为 owner）
  async ensureLogin() {
    const app = getApp();
    if (getToken()) {
      try {
        const { user } = await callApi('getMe');
        app.globalData.user = user;
        return;
      } catch (e) {
        /* token 失效，走重新登录 */
      }
    }
    try {
      const { token, user, claimedOwner } = await callApi('login');
      setToken(token);
      app.globalData.user = user;
      if (claimedOwner) {
        wx.showToast({ title: t('login.ownerClaimed'), icon: 'none' });
      }
    } catch (e) {
      console.error('[index] 静默登录失败', e);
    }
  },

  // 切语言时由 utils/i18n.refreshLang() 回调
  refreshLang() {
    this.setData({
      cats: decorate(FAKE_CATS),
      labels: buildLabels(),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    updateTabBar();
  },

  onCardSelect() {
    wx.showToast({ title: '详情页（Task 5）', icon: 'none' });
  },
});
