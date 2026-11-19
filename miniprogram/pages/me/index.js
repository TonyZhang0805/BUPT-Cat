const { t } = require('../../utils/i18n');
const { callApi, getToken, setToken, clearToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { displayNickname } = require('../../utils/cats');
const { updateTabBar, syncTabBarVisibility } = require('../../utils/tabbar');
const access = require('../../utils/access');
const { clearAllAiStorage } = require('../../utils/ai-draft');

const ROLE_KEY = { user: 'me.role.user', admin: 'me.role.admin', owner: 'me.role.owner' };
const roleKey = (role) => ROLE_KEY[role] || ROLE_KEY.user;

function buildText() {
  return {
    title: t('me.title'),
    nickname: t('me.nickname'),
    nicknamePlaceholder: t('me.nicknamePlaceholder'),
    nicknameHint: t('me.nicknameHint'),
    unsavedHint: t('me.unsavedHint'),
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
    favorites: t('me.favoritesEntry'),
    auditEntry: t('me.auditEntry'),
    usersEntry: t('me.usersEntry'),
    deleteAccount: t('me.deleteAccount'),
    deleteWarn: t('me.deleteWarn'),
    deleteConfirm: t('me.deleteConfirm'),
    deleteSuccess: t('me.deleteSuccess'),
    ownerNoDelete: t('me.ownerNoDelete'),
    wechatOnlyAvatar: t('me.wechatOnlyAvatar'),
    cancel: t('btn.cancel'),
  };
}

const credentialKey = (user) =>
  user && user.username ? 'me.credentialsEntry' : 'me.setCredentialsEntry';

Page({
  data: {
    txt: buildText(),
    // 未登录时导航标题为「登录」（owner 2026-11-18），登录后「我的」
    navTitleKey: 'login.title',
    loggedIn: false,
    user: null,
    roleLabel: '',
    nicknameDraft: '',
    nicknameDisplay: '', // 展示用昵称：系统默认昵称也要按当前语言翻译
    avatarPreview: '', // 页面展示用（本地临时图 或 云存储临时链接）
    avatarFileId: '', // 服务端存的 fileID（cloud://...）
    avatarTempPath: '', // 刚选中、还没上传的头像本地路径
    dirty: false,
    busy: false,
    credentialLabel: '', // 「用户名与密码 / 设置用户名密码」随账号状态切换
    confirmingDelete: false,
    pendingCount: 0, // 审核中心红点：待审总数（新提交 + 待审照片）
  },

  onLoad() {
    // 首屏直接用本地 token 决定标题，避免「登录 → 我的」闪一下
    this.setData({ navTitleKey: access.meNavTitleKey(!!getToken()) });
  },

  onShow() {
    // 先按本地 token 同步一次登录态：未登录时立刻收起 tabBar、标题改为「登录」，
    // 不等 getMe 返回，避免先闪一下可点的底部 tab
    this.applyLoggedInState(!!getToken());
    this.refreshLang();
    // 保留用户还没保存的昵称/头像，别被后台数据覆盖
    this.loadMe({ keepDrafts: true }).then(() => this.loadPendingCount());
  },

  // 未登录时：标题「登录」+ 隐藏 tabBar（不登录就不能靠底部 tab 切走）；登录后恢复
  applyLoggedInState(loggedIn) {
    this.setData({ loggedIn, navTitleKey: access.meNavTitleKey(loggedIn) });
    syncTabBarVisibility(!access.shouldHideTabBar(loggedIn));
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  refreshLang() {
    const role = (this.data.user && this.data.user.role) || 'user';
    this.setData({
      txt: buildText(),
      nicknameDisplay: displayNickname(this.data.user && this.data.user.nickname) || '',
      roleLabel: t(roleKey(role)),
      credentialLabel: t(credentialKey(this.data.user)),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    updateTabBar();
  },

  async loadMe(options) {
    const keepDrafts = !!(options && options.keepDrafts);
    if (!getToken()) {
      this.setData({ user: null });
      this.applyLoggedInState(false);
      return;
    }
    try {
      const { user } = await callApi('getMe');
      getApp().globalData.user = user;
      const dirty = this.data.dirty;
      // 有未保存修改时只更新账号信息，不动草稿（下拉刷新不会把刚改的昵称/头像弄没）
      const patch = {
        loggedIn: true,
        user,
        nicknameDisplay: displayNickname(user.nickname) || '',
        roleLabel: t(roleKey(user.role)),
        credentialLabel: t(credentialKey(user)),
      };
      if (!keepDrafts || !dirty) {
        patch.nicknameDraft = user.nickname;
        patch.avatarFileId = user.avatarUrl || '';
        patch.avatarTempPath = '';
        patch.avatarPreview = await this.resolveAvatar(user.avatarUrl);
        patch.dirty = false;
      }
      this.setData(patch);
      this.applyLoggedInState(true);
    } catch (e) {
      // 只有鉴权失败才退出登录；网络错误保留当前登录态，只提示
      if (e && e.code === 'UNAUTHORIZED') {
        clearToken();
        this.setData({ user: null });
        this.applyLoggedInState(false);
        return;
      }
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 审核中心红点：管理员/创建者才查；从审核页返回时 onShow 会重新拉，数字随审核实时变化
  async loadPendingCount() {
    const user = this.data.user;
    if (!user || (user.role !== 'admin' && user.role !== 'owner')) {
      this.setData({ pendingCount: 0 });
      return;
    }
    try {
      const res = await callApi('countPending');
      this.setData({ pendingCount: (res && res.total) || 0 });
    } catch (e) {
      this.setData({ pendingCount: 0 });
    }
  },

  // 云存储 fileID 不能直接给 <image>，要换成临时链接；普通网址原样用
  async resolveAvatar(url) {
    if (!url) return '';
    if (url.indexOf('cloud://') !== 0) return url;
    try {
      const res = await wx.cloud.getTempFileURL({ fileList: [url] });
      const item = (res.fileList || [])[0];
      return item && item.tempFileURL ? item.tempFileURL : '';
    } catch (e) {
      return '';
    }
  },

  // 头像有变化就上传到云存储，存 fileID（本地临时路径存库重启后必然失效）
  async uploadAvatar() {
    const tempPath = this.data.avatarTempPath;
    if (!tempPath) return this.data.avatarFileId;
    const userId = (this.data.user && this.data.user._id) || 'me';
    const up = await wx.cloud.uploadFile({
      cloudPath: `avatars/${userId}/${Date.now()}.jpg`,
      filePath: tempPath,
    });
    return up.fileID;
  },

  goPage(e) {
    const url = e.currentTarget.dataset.url;
    if (url) wx.navigateTo({ url });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/index' });
  },

  goCredentials() {
    wx.navigateTo({ url: '/pages/credentials/index' });
  },

  onNicknameInput(e) {
    const value = e.detail.value;
    const saved = (this.data.user && this.data.user.nickname) || '';
    this.setData({
      nicknameDraft: value,
      dirty: value !== saved || !!this.data.avatarTempPath,
    });
  },

  onChooseAvatar(e) {
    this.setData({
      avatarTempPath: e.detail.avatarUrl,
      avatarPreview: e.detail.avatarUrl,
      dirty: true,
    });
  },

  async onSave() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      const payload = { nickname: this.data.nicknameDraft };
      if (this.data.avatarTempPath) payload.avatarUrl = await this.uploadAvatar();
      const { user } = await callApi('setProfile', payload);
      getApp().globalData.user = user;
      this.setData({
        user,
        busy: false,
        nicknameDraft: user.nickname,
        nicknameDisplay: displayNickname(user.nickname) || '',
        avatarFileId: user.avatarUrl || '',
        avatarTempPath: '',
        avatarPreview: await this.resolveAvatar(user.avatarUrl),
        dirty: false,
        roleLabel: t(roleKey(user.role)),
      });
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
    clearAllAiStorage();
    getApp().globalData.user = null;
    try {
      wx.setStorageSync('skipAutoLogin', '1'); // 主动退出后不要再被静默登录拉回去
    } catch (e) {
      /* ignore */
    }
    this.applyLoggedInState(false);
    this.setData({ user: null });
    // 退出后直接去登录页，且登录页不允许返回（未登录时没有底部 tab / 返回箭头）
    wx.reLaunch({ url: '/pages/login/index' });
  },
  // 注销账号：总管理员禁止（服务端也拦），其余账号二次确认后删除
  onDeleteTap() {
    if (this.data.user && this.data.user.role === 'owner') {
      wx.showToast({ title: this.data.txt.ownerNoDelete, icon: 'none' });
      return;
    }
    this.setData({ confirmingDelete: true });
  },

  onDeleteCancel() {
    this.setData({ confirmingDelete: false });
  },

  async onDeleteConfirm() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await callApi('deleteAccount');
    } catch (e) {
      this.setData({ busy: false, confirmingDelete: false });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
      return;
    }
    clearToken();
    setToken('');
    clearAllAiStorage();
    getApp().globalData.user = null;
    try {
      wx.setStorageSync('skipAutoLogin', '1'); // 注销后不要被静默登录立刻重建账号
    } catch (e) {
      /* ignore */
    }
    this.setData({ busy: false, confirmingDelete: false, loggedIn: false, user: null });
    wx.showToast({ title: this.data.txt.deleteSuccess, icon: 'success' });
    wx.reLaunch({ url: '/pages/login/index' });
  },

  // 下拉刷新：刷新账号信息，但保留未保存的昵称/头像修改
  async onPullDownRefresh() {
    try {
      this.refreshLang();
      await this.loadMe({ keepDrafts: true });
      await this.loadPendingCount();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
