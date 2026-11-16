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
