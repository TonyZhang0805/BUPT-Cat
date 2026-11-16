const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');

const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

function decorate(cats) {
  return (cats || []).map((cat) => ({ ...cat, campusLabel: t(CAMPUS_KEYS[cat.campus] || CAMPUS_KEYS.xitucheng) }));
}

function buildText() {
  return {
    title: t('audit.title'),
    pendingNew: t('audit.pendingNew'),
    pendingEdits: t('audit.pendingEdits'),
    approve: t('btn.approve'),
    reject: t('btn.reject'),
    rejectTitle: t('audit.rejectTitle'),
    empty: t('audit.empty'),
    approveConfirm: t('audit.approveConfirm'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    none: t('common.none'),
  };
}

Page({
  data: {
    txt: {},
    pendingNew: [],
    pendingEdits: [],
    busy: false,
  },

  onLoad() {
    this.refreshLang();
    this.load();
  },

  onShow() {
    if (this.loadedOnce) this.load();
    this.loadedOnce = true;
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    this.setData({
      pendingNew: decorate(this.data.pendingNew),
      pendingEdits: decorate(this.data.pendingEdits),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  async load() {
    try {
      const res = await callApi('listPending');
      this.setData({
        pendingNew: decorate(res.pendingNew),
        pendingEdits: decorate(res.pendingEdits),
      });
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  onApprove(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: this.data.txt.approveConfirm,
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await callApi('approve', { id });
          this.load();
        } catch (err) {
          wx.showToast({ title: t(keyForError(err)), icon: 'none' });
        }
      },
    });
  },

  onReject(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: this.data.txt.rejectTitle,
      editable: true,
      placeholderText: this.data.txt.rejectTitle,
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await callApi('reject', { id, reason: res.content || '' });
          this.load();
        } catch (err) {
          wx.showToast({ title: t(keyForError(err)), icon: 'none' });
        }
      },
    });
  },
  // 下拉刷新：重新拉待审列表
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
