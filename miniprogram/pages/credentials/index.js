const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');

function buildText() {
  return {
    title: t('credentials.title'),
    setTitle: t('credentials.setTitle'),
    changeTitle: t('credentials.changeTitle'),
    username: t('credentials.username'),
    usernameHint: t('credentials.usernameHint'),
    usernameLocked: t('credentials.usernameLocked'),
    password: t('credentials.password'),
    newPassword: t('credentials.newPassword'),
    oldPassword: t('credentials.oldPassword'),
    confirmPassword: t('credentials.confirmPassword'),
    show: t('credentials.show'),
    hide: t('credentials.hide'),
    wechatNoOld: t('credentials.wechatNoOld'),
    needOldHint: t('credentials.needOldHint'),
    setSuccess: t('credentials.setSuccess'),
    changeSuccess: t('credentials.changeSuccess'),
    mismatch: t('credentials.mismatch'),
    usernameRequired: t('credentials.usernameRequired'),
    passwordRequired: t('credentials.passwordRequired'),
    oldRequired: t('credentials.oldRequired'),
    bindTitle: t('credentials.bindTitle'),
    bindHint: t('credentials.bindHint'),
    boundHint: t('credentials.boundHint'),
    bindWechat: t('me.bindWechat'),
    save: t('btn.save'),
    saved: t('me.saveSuccess'),
  };
}

Page({
  data: {
    txt: buildText(),
    loaded: false,
    user: null,
    hasUsername: false,
    hasPassword: false,
    needsOld: false, // 未绑定微信的账号改密码必须先验原密码
    usernameDraft: '',
    oldPasswordDraft: '',
    passwordDraft: '',
    confirmDraft: '',
    showOld: false,
    showPassword: false,
    showConfirm: false,
    busy: false,
    errorText: '',
  },

  onLoad() {
    this.refreshLang();
    this.loadUser();
  },

  onShow() {
    this.refreshLang();
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  async loadUser() {
    try {
      const { user } = await callApi('getMe');
      this.applyUser(user);
    } catch (e) {
      this.setData({ loaded: true });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  applyUser(user) {
    getApp().globalData.user = user;
    this.setData({
      loaded: true,
      user,
      hasUsername: !!user.username,
      hasPassword: !!user.hasPassword,
      needsOld: !!user.hasPassword && !user.hasWechat,
      usernameDraft: user.username || '',
    });
  },

  onUsername(e) {
    this.setData({ usernameDraft: e.detail.value, errorText: '' });
  },

  onOldPassword(e) {
    this.setData({ oldPasswordDraft: e.detail.value, errorText: '' });
  },

  onPassword(e) {
    this.setData({ passwordDraft: e.detail.value, errorText: '' });
  },

  onConfirmPassword(e) {
    this.setData({ confirmDraft: e.detail.value, errorText: '' });
  },

  toggleOld() {
    this.setData({ showOld: !this.data.showOld });
  },

  togglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  toggleConfirm() {
    this.setData({ showConfirm: !this.data.showConfirm });
  },

  async onSave() {
    if (this.data.busy) return;
    const txt = this.data.txt;
    const password = this.data.passwordDraft;

    if (!this.data.hasUsername) {
      const username = String(this.data.usernameDraft || '').trim();
      if (!username) {
        this.setData({ errorText: txt.usernameRequired });
        return;
      }
      if (!password) {
        this.setData({ errorText: txt.passwordRequired });
        return;
      }
      if (password !== this.data.confirmDraft) {
        this.setData({ errorText: txt.mismatch });
        return;
      }
      this.submit('setCredentials', { username, password }, txt.setSuccess);
      return;
    }

    if (!password) {
      this.setData({ errorText: txt.passwordRequired });
      return;
    }
    if (password !== this.data.confirmDraft) {
      this.setData({ errorText: txt.mismatch });
      return;
    }
    if (this.data.needsOld && !this.data.oldPasswordDraft) {
      this.setData({ errorText: txt.oldRequired });
      return;
    }

    const payload = { password };
    if (this.data.needsOld) payload.oldPassword = this.data.oldPasswordDraft;
    this.submit('changePassword', payload, txt.changeSuccess);
  },

  async submit(action, payload, successText) {
    this.setData({ busy: true, errorText: '' });
    try {
      const { user } = await callApi(action, payload);
      this.setData({
        busy: false,
        oldPasswordDraft: '',
        passwordDraft: '',
        confirmDraft: '',
        showOld: false,
        showPassword: false,
        showConfirm: false,
      });
      this.applyUser(user);
      wx.showToast({ title: successText, icon: 'success' });
      wx.navigateBack();
    } catch (e) {
      this.setData({ busy: false, errorText: t(keyForError(e)) });
    }
  },

  async onBindWechat() {
    if (this.data.busy) return;
    this.setData({ busy: true, errorText: '' });
    try {
      const { user } = await callApi('bindWechat');
      this.applyUser(user);
      this.setData({ busy: false });
      wx.showToast({ title: this.data.txt.saved, icon: 'success' });
    } catch (e) {
      this.setData({ busy: false, errorText: t(keyForError(e)) });
    }
  },

  onPullDownRefresh() {
    this.refreshLang();
    this.loadUser().then(() => wx.stopPullDownRefresh());
  },
});
