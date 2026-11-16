const { t } = require('../../utils/i18n');
const { callApi, setToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');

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
  },

  onLoad() {
    this.refreshLang();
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
      try { wx.removeStorageSync('skipAutoLogin'); } catch (e) { /* ignore */ }
      getApp().globalData.user = user;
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
      try { wx.removeStorageSync('skipAutoLogin'); } catch (e) { /* ignore */ }
      getApp().globalData.user = user;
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
