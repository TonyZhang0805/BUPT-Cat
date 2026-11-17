const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');

const STATUS_KEYS = { pending: 'status.pending', approved: 'status.approved', rejected: 'status.rejected' };

function buildText() {
  return {
    title: t('me.mySubmissionsTitle'),
    empty: t('me.emptySubmissions'),
    reason: t('my.rejectReason'),
    pendingEditHint: t('my.pendingEditHint'),
  };
}

Page({
  data: {
    txt: {},
    cats: [],
  },

  onLoad() {
    this.refreshLang();
    this.load();
  },

  // 从详情/编辑页返回时刷新列表，避免看到的还是旧状态
  onShow() {
    if (this.loadedOnce) this.load();
    else this.loadedOnce = true;
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    this.decorate();
  },

  decorate() {
    const cats = (this.data.rawCats || []).map((cat) => ({
      ...cat,
      statusLabel: t(STATUS_KEYS[cat.status] || STATUS_KEYS.pending),
    }));
    this.setData({ cats });
  },

  async load() {
    try {
      const { cats } = await callApi('listMySubmissions');
      this.setData({ rawCats: cats || [] });
      this.decorate();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  onTapCat(e) {
    const id = e.currentTarget.dataset.id;
    const status = e.currentTarget.dataset.status;
    // 待审/被驳回的档案详情接口取不到，跳过去只会显示「猫咪不存在」，改为提示当前状态
    if (status !== 'approved') {
      wx.showToast({ title: t(STATUS_KEYS[status] || 'status.pending'), icon: 'none' });
      return;
    }
    wx.navigateTo({ url: `/pages/detail/index?id=${id}` });
  },
  // 下拉刷新：重新拉我的投稿列表
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
