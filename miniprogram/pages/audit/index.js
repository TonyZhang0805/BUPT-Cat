const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls, displayNickname } = require('../../utils/cats');
const photoMonth = require('../../utils/photo-month');

const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

function campusLabel(campus) {
  return t(CAMPUS_KEYS[campus] || CAMPUS_KEYS.xitucheng);
}

function buildText() {
  return {
    title: t('audit.title'),
    pendingNew: t('audit.pendingNew'),
    pendingEdits: t('audit.pendingEdits'),
    pendingPhotos: t('audit.pendingPhotos'),
    reviewHint: t('audit.reviewHint'),
    approve: t('btn.approve'),
    reject: t('btn.reject'),
    rejectTitle: t('audit.rejectTitle'),
    empty: t('audit.empty'),
    approveConfirm: t('audit.approveConfirm'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    none: t('common.none'),
    photoUploader: t('audit.photoUploader'),
  };
}

Page({
  data: {
    txt: {},
    pendingNew: [],
    pendingEdits: [],
    pendingPhotos: [],
    counts: { newCats: 0, edits: 0, photos: 0, total: 0 },
    busy: false,
  },

  onLoad() {
    this.raw = { pendingNew: [], pendingEdits: [], pendingPhotos: [] };
    this.urlMap = {};
    this.counts = { newCats: 0, edits: 0, photos: 0, total: 0 };
    this.refreshLang();
    this.load();
  },

  onShow() {
    if (this.loadedOnce) this.load();
    this.loadedOnce = true;
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    this.applyData();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  // 原始数据存 this.raw，语言切换/刷新时统一重新装饰（校区、缩略图 URL）
  applyData() {
    const raw = this.raw || {};
    const urlMap = this.urlMap || {};
    const withThumb = (cat) => {
      const photo = (cat.photos || [])[0];
      return {
        ...cat,
        campusLabel: campusLabel(cat.campus),
        thumbUrl: (photo && urlMap[photo.fileId]) || '',
      };
    };
    this.setData({
      pendingNew: (raw.pendingNew || []).map(withThumb),
      pendingEdits: (raw.pendingEdits || []).map(withThumb),
      pendingPhotos: (raw.pendingPhotos || []).map((photo) => ({
        ...photo,
        campusLabel: campusLabel(photo.campus),
        uploader: displayNickname(photo.uploaderNickname) || '',
        monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
        url: urlMap[photo.fileId] || '',
      })),
      counts: this.counts || { newCats: 0, edits: 0, photos: 0, total: 0 },
    });
  },

  async load() {
    try {
      const res = await callApi('listPending');
      this.raw = {
        pendingNew: res.pendingNew || [],
        pendingEdits: res.pendingEdits || [],
        pendingPhotos: res.pendingPhotos || [],
      };
      this.counts = res.counts || { newCats: 0, edits: 0, photos: 0, total: 0 };
      const fileIds = [];
      (this.raw.pendingNew || []).concat(this.raw.pendingEdits || []).forEach((cat) => {
        (cat.photos || []).forEach((photo) => fileIds.push(photo.fileId));
      });
      (this.raw.pendingPhotos || []).forEach((photo) => fileIds.push(photo.fileId));
      this.urlMap = await resolveTempUrls(fileIds);
      this.applyData();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 点条目 → 审核详情页（能看到完整内容 / 照片后再决定）
  onRowTap(e) {
    const dataset = e.currentTarget.dataset;
    if (!dataset.type || !dataset.id) return;
    let url = `/pages/review/index?type=${dataset.type}&id=${dataset.id}`;
    if (dataset.type === 'photo' && dataset.photo) url += `&photo=${dataset.photo}`;
    wx.navigateTo({ url });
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
          this.load();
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
          this.load();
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
