const { t } = require('../../utils/i18n');
const { callApi, setToken, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { syncTabBarVisibility } = require('../../utils/tabbar');
const access = require('../../utils/access');

function buildText() {
  return {
    appName: t('app.name'),
    subtitle: t('app.subtitle'),
    wechat: t('login.wechat'),
    or: t('login.or'),
    username: t('login.username'),
    password: t('login.password'),
    login: t('login.login'),
    register: t('login.register'),
    hint: t('login.bindHint'),
    forgot: t('login.forgot'),
    forgotHint: t('login.forgotHint'),
    forgotWechat: t('login.forgotWechat'),
  };
}

Page({
  data: {
    txt: buildText(),
    username: '',
    password: '',
    busy: false,
    errorText: '',
    forgotOpen: false, // 忘记密码 → 展开「改用微信登录」提示
    // 未登录时登录页是唯一入口：隐藏左上角返回箭头与底部 tabBar（owner 2026-11-18）
    showBack: false,
  },

  onLoad() {
    this.applyGuestState();
    this.refreshLang();
  },

  onShow() {
    this.applyGuestState();
  },

  applyGuestState() {
    const loggedIn = !!getToken();
    this.setData({ showBack: access.shouldShowBackOnLogin(loggedIn) });
    syncTabBarVisibility(!access.shouldHideTabBar(loggedIn));
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  onUsername(e) {
    this.setData({ username: e.detail.value, errorText: '' });
  },

  onPassword(e) {
    this.setData({ password: e.detail.value, errorText: '' });
  },

  onForgot() {
    this.setData({ forgotOpen: !this.data.forgotOpen });
  },

  async onWechatLogin() {
    if (this.data.busy) return;
    this.setData({ busy: true, errorText: '' });
    try {
      const { token, user } = await callApi('login');
      setToken(token);
      try { wx.setStorageSync('lastAuthMethod', 'wechat'); } catch (e) { /* ignore */ }
      try { wx.removeStorageSync('skipAutoLogin'); } catch (e) { /* ignore */ }
      getApp().globalData.user = user;
      // 登录成功后回到首页，首页 onShow 会恢复底部 tabBar
      wx.reLaunch({ url: '/pages/index/index' });
    } catch (e) {
      this.setData({ busy: false, errorText: t(keyForError(e)) });
    }
  },

  onPasswordTap() {
    // 账号密码登录态由下方表单处理
    this.submit('loginByPassword');
  },

  onRegisterTap() {
    this.submit('register');
  },

  async submit(action) {
    if (this.data.busy) return;
    this.setData({ busy: true, errorText: '' });
    try {
      const { token, user } = await callApi(action, {
        username: this.data.username,
        password: this.data.password,
      });
      setToken(token);
      try { wx.setStorageSync('lastAuthMethod', 'password'); } catch (e) { /* ignore */ }
      try { wx.removeStorageSync('skipAutoLogin'); } catch (e) { /* ignore */ }
      getApp().globalData.user = user;
      // 登录成功后回到首页，首页 onShow 会恢复底部 tabBar
      wx.reLaunch({ url: '/pages/index/index' });
    } catch (e) {
      this.setData({ busy: false, errorText: t(keyForError(e)) });
    }
  },
  // 下拉刷新：登录页没有需要刷新的数据，直接收起刷新动画
  onPullDownRefresh() {
    wx.stopPullDownRefresh();
  },
});
