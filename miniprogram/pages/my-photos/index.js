const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls } = require('../../utils/cats');
const photoMonth = require('../../utils/photo-month');
const photoReview = require('../../utils/photo-review');

const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };
// 待审照片没有角标（owner 需求）；已通过 / 已驳回漂浮显示
const STATUS_LABEL_KEYS = { approved: 'status.approved', rejected: 'status.rejected' };
function statusLabel(status) {
  const key = STATUS_LABEL_KEYS[status];
  return key ? t(key) : '';
}

function campusLabel(campus) {
  return t(CAMPUS_KEYS[campus] || CAMPUS_KEYS.xitucheng);
}

function parsePhotoIds(query) {
  const raw = (query && (query.photos || query.photo)) || '';
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch (e) {
    /* 非法转义时保留原值 */
  }
  return String(text)
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

function buildText() {
  return {
    title: t('my.photoGroupTitle'),
    approved: t('status.approved'),
    rejected: t('status.rejected'),
    deleteSelected: t('my.deleteSelected'),
    deleteGroup: t('my.deleteGroup'),
    deletePhotoTitle: t('my.deletePhotoTitle'),
    deletePhotoContent: t('my.deletePhotoContent'),
    deleteGroupTitle: t('my.deleteGroupTitle'),
    deleteGroupContent: t('my.deleteGroupContent'),
    photoAllApproved: t('my.photoAllApproved'),
    photoApprovedHint: t('my.photoApprovedHint'),
    photoDeleted: t('my.photoDeleted'),
    selectAll: t('review.selectAll'),
    deselectAll: t('review.deselectAll'),
    selectedCount: t('review.selectedCount'),
    preview: t('review.preview'),
    hint: t('my.photoGroupHint'),
    retry: t('common.retry'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    loading: t('common.loading'),
    retry: t('common.retry'),
  };
}

Page({
  data: {
    txt: {},
    catId: '',
    loading: true,
    loadError: '',
    catName: '',
    campusLabel: '',
    photos: [],
    counts: { approved: 0, rejected: 0, pending: 0 },
    canDelete: false,
    hasDeletable: false,
    allApproved: false,
    deletableCount: 0,
    selectedCount: 0,
    allSelected: false,
    busy: false,
  },

  onLoad(query) {
    this.photoIds = parsePhotoIds(query);
    this.setData({
      catId: (query && (query.catId || query.id)) || '',
      txt: buildText(),
    });
    this.load();
  },

  // 从删除确认/其它页面返回时刷新（保证列表与数据库一致）
  onShow() {
    if (this.loadedOnce) this.load();
    else this.loadedOnce = true;
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    this.applyData();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  async load() {
    if (!this.data.catId || !this.photoIds.length) {
      this.setData({ loading: false, loadError: t('err.photo.notFound') });
      return;
    }
    this.setData({ loading: true, loadError: '' });
    try {
      const res = await callApi('getMyPhotoSubmission', {
        catId: this.data.catId,
        photoIds: this.photoIds,
      });
      const photos = (res && res.photos) || [];
      const urlMap = await resolveTempUrls(photos.map((photo) => photo.fileId));
      this.catName = (res.cat && res.cat.name) || '';
      this.campusKey = (res.cat && res.cat.campus) || '';
      this.counts = (res && res.counts) || { approved: 0, rejected: 0, pending: 0 };
      this.canDelete = !!(res && res.canDelete);
      this.rawPhotos = photos.map((photo) => ({
        photoId: photo.photoId,
        url: urlMap[photo.fileId] || '',
        status: photo.status,
        takenMonth: photo.takenMonth || '',
      }));
      this.setData({ loading: false, loadError: '' });
      this.applyData();
    } catch (e) {
      this.setData({ loading: false, loadError: t(keyForError(e)) });
    }
  },

  applyData() {
    const prevSelected = {};
    (this.data.photos || []).forEach((photo) => {
      if (photo.selected) prevSelected[photo.photoId] = true;
    });
    const photos = (this.rawPhotos || []).map((photo) => ({
      photoId: photo.photoId,
      url: photo.url,
      status: photo.status,
      statusLabel: statusLabel(photo.status),
      // month / campus 在 applyData 里现算，切语言时 refreshLang 才能跟着变
      monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
      deletable: photoReview.isDeletable(photo),
      selected: !!prevSelected[photo.photoId],
    }));
    const sync = photoReview.syncSelection(photos);
    const deletablePhotos = photos.filter((photo) => photo.deletable);
    this.setData({
      catName: this.catName || '',
      campusLabel: this.campusKey ? campusLabel(this.campusKey) : '',
      photos,
      counts: this.counts || { approved: 0, rejected: 0, pending: 0 },
      canDelete: this.canDelete,
      hasDeletable: deletablePhotos.length > 0,
      allApproved: photos.length > 0 && deletablePhotos.length === 0,
      deletableCount: deletablePhotos.length,
      selectedCount: sync.selectedCount,
      allSelected: deletablePhotos.length > 0 && sync.selectedCount === deletablePhotos.length,
    });
  },

  onPhotoTap(e) {
    if (this.data.busy) return;
    const index = Number(e.currentTarget.dataset.index);
    const photos = (this.data.photos || []).slice();
    if (!(index >= 0 && index < photos.length)) return;
    if (!photos[index].deletable) {
      // 已通过的照片不能选，点了直接看大图
      const urls = photos.map((photo) => photo.url).filter(Boolean);
      if (urls.length) {
        wx.previewImage({ urls, current: photos[index].url || urls[0] });
      }
      return;
    }
    const next = photoReview.togglePhoto(photos, index);
    const sync = photoReview.syncSelection(next);
    const deletable = next.filter((photo) => photo.deletable).length;
    this.setData({
      photos: next,
      selectedCount: sync.selectedCount,
      allSelected: deletable > 0 && sync.selectedCount === deletable,
    });
  },

  onPreviewPhoto(e) {
    const index = Number(e.currentTarget.dataset.index);
    const list = this.data.photos || [];
    const target = list[index];
    const urls = list.map((photo) => photo.url).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({ urls, current: (target && target.url) || urls[0] });
  },

  onToggleAll() {
    if (this.data.busy || !this.data.hasDeletable) return;
    const selectAll = !this.data.allSelected;
    const photos = (this.data.photos || []).map((photo) =>
      photo.deletable ? { ...photo, selected: selectAll } : photo
    );
    const sync = photoReview.syncSelection(photos);
    const deletable = photos.filter((photo) => photo.deletable).length;
    this.setData({
      photos,
      selectedCount: sync.selectedCount,
      allSelected: deletable > 0 && sync.selectedCount === deletable,
    });
  },

  onDeleteSelected() {
    const ids = photoReview.selectedPhotoIds(this.data.photos);
    if (!ids.length) {
      wx.showToast({ title: t('err.audit.noSelection'), icon: 'none' });
      return;
    }
    wx.showModal({
      title: this.data.txt.deletePhotoTitle,
      content: t('my.deletePhotoContent', { n: ids.length }),
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      confirmColor: '#b4453c',
      success: (res) => {
        if (res.confirm) this.deletePhotos(ids);
      },
    });
  },

  onDeleteGroup() {
    if (!this.data.canDelete) return;
    const ids = (this.data.photos || []).map((photo) => photo.photoId);
    if (!ids.length) return;
    wx.showModal({
      title: this.data.txt.deleteGroupTitle,
      content: this.data.txt.deleteGroupContent,
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      confirmColor: '#b4453c',
      success: (res) => {
        if (res.confirm) this.deletePhotos(ids);
      },
    });
  },

  async deletePhotos(photoIds) {
    if (this.data.busy) return;
    this.setData({ busy: true });
    const total = (this.data.photos || []).length;
    try {
      await callApi('deleteMySubmission', { catId: this.data.catId, photoIds });
      wx.showToast({ title: this.data.txt.photoDeleted, icon: 'success' });
      this.setData({ busy: false });
      // 本次把页面上的照片全删了（整组删除）：直接返回列表，不用再拉一次详情
      // （再拉时这些 photoId 已不存在，服务端会按「没有权限」处理）
      if (photoIds.length >= total) {
        setTimeout(() => wx.navigateBack(), 600);
        return;
      }
      await this.load();
    } catch (e) {
      this.setData({ busy: false });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
      this.load();
    }
  },

  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
