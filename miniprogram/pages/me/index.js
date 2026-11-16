const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken, clearToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { updateTabBar } = require('../../utils/tabbar');

const ROLE_KEY = { user: 'me.role.user', admin: 'me.role.admin', owner: 'me.role.owner' };
const roleKey = (role) => ROLE_KEY[role] || ROLE_KEY.user;

function buildText() {
  return {
    title: t('me.title'),
    nickname: t('me.nickname'),
    nicknamePlaceholder: t('me.nicknamePlaceholder'),
    nicknameHint: t('me.nicknameHint'),
    role: t('me.role'),
    contact: t('me.contact'),
    loginFirst: t('me.loginFirst'),
    loginHint: t('me.loginHint'),
    login: t('btn.login'),
    logout: t('btn.logout'),
    save: t('me.saveProfile'),
    chooseAvatar: t('me.chooseAvatar'),
    bindWechat: t('me.bindWechat'),
    boundWechat: t('me.boundWechat'),
    saveSuccess: t('me.saveSuccess'),
    more: t('btn.more'),
    mySubmissions: t('me.mySubmissionsTitle'),
    auditEntry: t('me.auditEntry'),
    usersEntry: t('me.usersEntry'),
  };
}

Page({
  data: {
    txt: buildText(),
    loggedIn: false,
    user: null,
    roleLabel: '',
    nicknameDraft: '',
    avatarUrlDraft: '',
    busy: false,
  },

  onShow() {
    this.refreshLang();
    this.loadMe();
  },

  refreshLang() {
    const role = (this.data.user && this.data.user.role) || 'user';
    this.setData({
      txt: buildText(),
      roleLabel: t(roleKey(role)),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    updateTabBar();
  },

  async loadMe() {
    if (!getToken()) {
      this.setData({ loggedIn: false, user: null });
      return;
    }
    try {
      const { user } = await callApi('getMe');
      getApp().globalData.user = user;
      this.setData({
        loggedIn: true,
        user,
        nicknameDraft: user.nickname,
        avatarUrlDraft: user.avatarUrl,
        roleLabel: t(roleKey(user.role)),
      });
    } catch (e) {
      if (e && e.code === 'UNAUTHORIZED') clearToken();
      this.setData({ loggedIn: false, user: null });
    }
  },

  goPage(e) {
    const url = e.currentTarget.dataset.url;
    if (url) wx.navigateTo({ url });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/index' });
  },

  onNicknameInput(e) {
    this.setData({ nicknameDraft: e.detail.value });
  },

  onChooseAvatar(e) {
    this.setData({ avatarUrlDraft: e.detail.avatarUrl });
  },

  async onSave() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      const payload = { nickname: this.data.nicknameDraft };
      if (this.data.avatarUrlDraft) payload.avatarUrl = this.data.avatarUrlDraft;
      const { user } = await callApi('setProfile', payload);
      getApp().globalData.user = user;
      this.setData({ user, busy: false, nicknameDraft: user.nickname, roleLabel: t(roleKey(user.role)) });
      wx.showToast({ title: this.data.txt.saveSuccess, icon: 'success' });
    } catch (e) {
      this.setData({ busy: false });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  async onBindWechat() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      const { user } = await callApi('bindWechat');
      getApp().globalData.user = user;
      this.setData({ user, busy: false });
    } catch (e) {
      this.setData({ busy: false });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  async onLogout() {
    const res = await new Promise((resolve) => {
      wx.showModal({
        title: this.data.txt.logout,
        content: this.data.txt.logout,
        success: (r) => resolve(r.confirm),
        fail: () => resolve(false),
      });
    });
    if (!res) return;
    try {
      await callApi('logout');
    } catch (e) {
      /* token 已失效也照常退出 */
    }
    clearToken();
    setToken('');
    getApp().globalData.user = null;
    try {
      wx.setStorageSync('skipAutoLogin', '1'); // 主动退出后不要再被静默登录拉回去
    } catch (e) {
      /* ignore */
    }
    this.setData({ loggedIn: false, user: null });
    wx.reLaunch({ url: '/pages/login/index' });
  },
  // 下拉刷新：重新拉一次我的信息
  async onPullDownRefresh() {
    try {
      this.refreshLang();
      await this.loadMe();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
