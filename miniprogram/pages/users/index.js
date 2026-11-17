const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { displayNickname } = require('../../utils/cats');
const userFilter = require('../../utils/user-filter');

const ROLE_KEYS = { user: 'me.role.user', admin: 'me.role.admin', owner: 'me.role.owner' };
const ROLE_FILTERS = [
  { key: 'all', labelKey: 'users.roleAll' },
  { key: 'owner', labelKey: 'me.role.owner' },
  { key: 'admin', labelKey: 'me.role.admin' },
  { key: 'user', labelKey: 'me.role.user' },
];

function buildText() {
  return {
    title: t('users.title'),
    role: t('me.role'),
    mute: t('users.mute'),
    muteDays: t('users.muteDays'),
    unmute: t('users.unmute'),
    setAdmin: t('users.setAdmin'),
    removeAdmin: t('users.removeAdmin'),
    transferOwner: t('users.transferOwner'),
    transferConfirm: t('users.transferOwnerConfirm'),
    empty: t('users.empty'),
    adminHint: t('users.adminHint'),
    ownerHint: t('users.ownerHint'),
    configTitle: t('users.configTitle'),
    ownerOnly: t('config.ownerOnly'),
    photoReview: t('config.photoReview'),
    ai: t('config.ai'),
    saveSuccess: t('users.saveSuccess'),
    reason: t('common.reason'),
    none: t('common.none'),
    wechatIdLabel: t('users.wechatIdLabel'),
    searchPlaceholder: t('users.searchPlaceholder'),
    roleFilter: t('users.roleFilter'),
    searchEmpty: t('users.searchEmpty'),
    loading: t('common.loading'),
    initCollections: t('users.initCollections'),
    initCollectionsHint: t('users.initCollectionsHint'),
  };
}

Page({
  data: {
    txt: {},
    users: [],
    config: null,
    myId: '',
    isOwner: false,
    // 用户搜索 + 角色筛选（F31/F32）
    keyword: '',
    role: 'all',
    roleTabs: [],
    emptyText: '',
    decoratedUsers: [],
  },

  onLoad() {
    this.refreshLang();
    this.load();
  },

  refreshLang() {
    this.setData({ txt: buildText(), roleTabs: this.buildRoleTabs() });
    this.decorate();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  buildRoleTabs(role) {
    const activeRole = role || this.data.role;
    return ROLE_FILTERS.map((item) => ({
      key: item.key,
      label: t(item.labelKey),
      active: item.key === activeRole,
    }));
  },

  // 关键字与角色叠加过滤（纯函数在 utils/user-filter.js）
  applyUserFilter() {
    const list = userFilter.filterUsers(this.data.decoratedUsers || [], {
      keyword: this.data.keyword,
      role: this.data.role,
    });
    const searching = !!userFilter.normalizeKeyword(this.data.keyword) || this.data.role !== 'all';
    const emptyText = searching ? this.data.txt.searchEmpty : this.data.txt.empty;
    this.setData({ users: list, emptyText });
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value });
    this.applyUserFilter();
  },

  onRoleTap(e) {
    const role = e.currentTarget.dataset.role;
    if (!role || role === this.data.role) return;
    // 注意先算 roleTabs 再 setData：buildRoleTabs 显式接收新角色，避免读到旧 data.role
    this.setData({ role, roleTabs: this.buildRoleTabs(role) });
    this.applyUserFilter();
  },

  decorate() {
    const me = getApp().globalData.user || {};
    this.setData({ myId: me._id || '', isOwner: me.role === 'owner' });
    const isOwner = me.role === 'owner';
    const users = (this.data.rawUsers || []).map((u) => {
      // 禁言/解除禁言只对普通用户；管理员行只有创建者能操作（撤管理员/移交）
      const canManage = u._id !== me._id && (u.role === 'user' || (u.role === 'admin' && isOwner));
      return {
        ...u,
        nickname: displayNickname(u.nickname) || u.nickname,
        roleLabel: t(ROLE_KEYS[u.role] || ROLE_KEYS.user),
        mutedLabel: u.mutedUntil && u.mutedUntil > Date.now() ? t('users.muted') : '',
        actionable: canManage,
      };
    });
    this.setData({ decoratedUsers: users });
    this.applyUserFilter();
  },

  async load() {
    try {
      const res = await callApi('listUsers');
      this.setData({ rawUsers: res.users || [], config: res.config || null });
      this.decorate();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  onUserTap(e) {
    const userId = e.currentTarget.dataset.id;
    const target = (this.data.users || []).filter((u) => u._id === userId)[0];
    if (!target) return;
    const me = getApp().globalData.user || {};
    if (target._id === me._id) return;
    if (target.role === 'owner') return;

    const items = [];
    const actions = [];
    // 禁言/解除禁言只针对普通用户；对管理员/创建者执行服务端必 403，不提供入口
    if (target.role === 'user') {
      const muted = target.mutedUntil && target.mutedUntil > Date.now();
      items.push(muted ? this.data.txt.unmute : this.data.txt.mute);
      actions.push(muted ? { kind: 'unmute' } : { kind: 'mute' });
    }
    if (this.data.isOwner) {
      items.push(target.role === 'admin' ? this.data.txt.removeAdmin : this.data.txt.setAdmin);
      actions.push({ kind: target.role === 'admin' ? 'removeAdmin' : 'setAdmin' });
      items.push(this.data.txt.transferOwner);
      actions.push({ kind: 'transferOwner' });
    }
    if (!items.length) return; // 无可执行操作时不弹空菜单

    const that = this;
    wx.showActionSheet({
      itemList: items,
      success(res) {
        that.runAction(actions[res.tapIndex], target);
      },
    });
  },

  async runAction(action, target) {
    if (!action) return;
    try {
      if (action.kind === 'mute') {
        const days = await this.askDays();
        if (!days) return;
        await callApi('muteUser', { userId: target._id, days });
      } else if (action.kind === 'unmute') {
        await callApi('muteUser', { userId: target._id, days: 0 });
      } else if (action.kind === 'setAdmin') {
        await callApi('setRole', { userId: target._id, role: 'admin' });
      } else if (action.kind === 'removeAdmin') {
        await callApi('setRole', { userId: target._id, role: 'user' });
      } else if (action.kind === 'transferOwner') {
        const ok = await this.confirm(this.data.txt.transferConfirm);
        if (!ok) return;
        await callApi('transferOwner', { userId: target._id });
        await this.relogin();
        return;
      }
      this.load();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  askDays() {
    return new Promise((resolve) => {
      wx.showModal({
        title: this.data.txt.mute,
        editable: true,
        placeholderText: this.data.txt.muteDays,
        success(res) {
          if (!res.confirm) return resolve(0);
          const days = parseInt(res.content, 10);
          resolve(days > 0 ? days : 0);
        },
        fail: () => resolve(0),
      });
    });
  },

  confirm(content) {
    return new Promise((resolve) => {
      wx.showModal({
        title: this.data.txt.transferOwner,
        content,
        success: (res) => resolve(!!res.confirm),
        fail: () => resolve(false),
      });
    });
  },

  // 移交后本人角色变化，重新取一次身份
  async relogin() {
    try {
      const { user } = await callApi('getMe');
      getApp().globalData.user = user;
    } catch (e) {
      /* ignore */
    }
    this.load();
    this.decorate();
  },

  onToggleConfig(e) {
    // 照片审核/AI 开关仅创建者可改，管理员只读可见
    if (!this.data.isOwner) {
      wx.showToast({ title: this.data.txt.ownerOnly, icon: 'none' });
      return;
    }
    const field = e.currentTarget.dataset.field;
    const config = this.data.config || {};
    const payload = {};
    payload[field] = !config[field];
    callApi('updateConfig', payload)
      .then(() => {
        wx.showToast({ title: this.data.txt.saveSuccess, icon: 'success' });
        this.load();
      })
      .catch((err) => wx.showToast({ title: t(keyForError(err)), icon: 'none' }));
  },

  // 幂等创建 v2 新集合（cat_favorites / cat_relations）；已存在不会报错
  async onInitCollections() {
    if (!this.data.isOwner) {
      wx.showToast({ title: this.data.txt.ownerOnly, icon: 'none' });
      return;
    }
    wx.showLoading({ title: this.data.txt.loading, mask: true });
    try {
      const res = await callApi('ensureCollections');
      wx.hideLoading();
      const created = (res && res.created) || [];
      wx.showToast({ title: t('users.initCollectionsDone', { n: created.length }), icon: 'none' });
      this.load();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: t(keyForError(err)), icon: 'none' });
    }
  },
  // 下拉刷新：重新拉用户列表与配置
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
