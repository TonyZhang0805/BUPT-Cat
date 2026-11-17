const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls } = require('../../utils/cats');
const photoMonth = require('../../utils/photo-month');

function buildText() {
  return {
    title: t('gallery.title'),
    total: t('gallery.total'),
    all: t('gallery.all'),
    filterHint: t('gallery.filterHint'),
    empty: t('gallery.empty'),
    loading: t('common.loading'),
    retry: t('common.retry'),
    loadFailed: t('gallery.loadFailed'),
    setCover: t('btn.setCover'),
    delete: t('common.delete'),
    deleteConfirm: t('photo.deleteConfirm'),
    coverBadge: t('photo.coverBadge'),
    pendingBadge: t('photo.pendingBadge'),
  };
}

Page({
  data: {
    catId: '',
    txt: {},
    catName: '',
    countLabel: '',
    monthFilters: [],
    selectedMonths: [],
    displayGroups: [],
    loading: true,
    loadError: '',
    isAdmin: false,
  },

  onLoad(query) {
    const catId = (query && query.catId) || (query && query.id) || '';
    const user = getApp().globalData.user;
    this.setData({
      catId,
      txt: buildText(),
      isAdmin: !!user && (user.role === 'admin' || user.role === 'owner'),
    });
    this.load();
  },

  refreshLang() {
    this.setData({
      txt: buildText(),
      countLabel: t('gallery.total', { n: (this.photos || []).length }),
    });
    // 月份标题与筛选项也要跟着语言重建（不重新请求）
    this.rebuildMonthView();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  async load() {
    if (!this.data.catId) {
      this.setData({ loading: false, loadError: t('err.cat.notFound') });
      return;
    }
    this.setData({ loading: true, loadError: '' });
    try {
      const res = await callApi('getCat', { id: this.data.catId });
      const cat = (res && res.cat) || {};
      // 只收真实照片；本地占位图不进入照片墙（owner 要求）
      const rawPhotos = (cat.photos || []).filter((photo) => photo && photo.fileId);
      const urlMap = await resolveTempUrls(rawPhotos.map((photo) => photo.fileId));
      this.coverPhotoId = cat.coverPhotoId || '';
      this.photos = rawPhotos
        .map((photo) => ({
          photoId: photo.photoId,
          url: urlMap[photo.fileId] || '',
          takenMonth: photoMonth.photoMonth(photo),
          isCover: !!this.coverPhotoId && photo.photoId === this.coverPhotoId,
          pending: photo.status !== 'approved',
        }))
        .filter((photo) => !!photo.url);
      this.catName = cat.name || '';
      // 有照片却一张临时链接都没解析出来：按加载失败处理（可重试），不要误显示「还没有照片」
      if (rawPhotos.length && !this.photos.length) {
        this.setData({ loading: false, loadError: t('gallery.loadFailed') });
        return;
      }
      this.monthGroups = photoMonth.groupPhotosByMonth(this.photos);
      this.setData({
        catName: this.catName,
        loading: false,
        loadError: '',
        countLabel: t('gallery.total', { n: this.photos.length }),
      });
      this.rebuildMonthView();
    } catch (e) {
      this.setData({ loading: false, loadError: t(keyForError(e)) });
    }
  },

  onRetry() {
    this.load();
  },

  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  // 由 monthGroups + 当前选中月份重建：筛选项、展示分组
  rebuildMonthView() {
    const groups = this.monthGroups || [];
    const selected = this.data.selectedMonths || [];
    const monthFilters = [
      { key: '', label: t('gallery.all'), active: selected.length === 0 },
    ].concat(
      groups.map((group) => ({
        key: group.key,
        label: photoMonth.monthLabel(group.key),
        active: selected.indexOf(group.key) >= 0,
      }))
    );
    const displayGroups = photoMonth
      .filterGroupsByMonths(groups, selected)
      .map((group) => ({
        key: group.key,
        label: photoMonth.monthLabel(group.key),
        items: group.items,
      }));
    this.visiblePhotos = [];
    displayGroups.forEach((group) => {
      group.items.forEach((photo) => this.visiblePhotos.push(photo.url));
    });
    this.setData({ monthFilters, displayGroups });
  },

  // 「全部」= 清空筛选；月份 chip 可多选
  onToggleMonth(e) {
    const key = e.currentTarget.dataset.key;
    let selected = (this.data.selectedMonths || []).slice();
    if (!key) {
      selected = [];
    } else {
      const index = selected.indexOf(key);
      if (index >= 0) selected.splice(index, 1);
      else selected.push(key);
    }
    this.setData({ selectedMonths: selected });
    this.rebuildMonthView();
  },

  onPreview(e) {
    const url = e.currentTarget.dataset.url;
    const urls = this.visiblePhotos || [];
    if (!url || !urls.length) return;
    wx.previewImage({ urls, current: urls.indexOf(url) >= 0 ? url : urls[0] });
  },

  // 管理员在照片墙也能管理被折叠的照片（设为封面 / 删除），否则第 7 张以后没有入口
  onPhotoManage(e) {
    if (!this.data.isAdmin) return;
    const photoId = e.currentTarget.dataset.id;
    const photo = (this.photos || []).filter((item) => item.photoId === photoId)[0];
    if (!photo) return;
    const actions = [];
    if (!photo.isCover) actions.push({ key: 'cover', label: this.data.txt.setCover });
    actions.push({ key: 'delete', label: this.data.txt.delete });
    wx.showActionSheet({
      itemList: actions.map((action) => action.label),
      success: (res) => {
        const action = actions[res.tapIndex];
        if (!action) return;
        if (action.key === 'cover') this.setCover(photoId);
        else this.deletePhoto(photoId);
      },
    });
  },

  async setCover(photoId) {
    wx.showLoading({ title: this.data.txt.setCover, mask: true });
    try {
      await callApi('setCover', { catId: this.data.catId, photoId });
      wx.hideLoading();
      wx.showToast({ title: this.data.txt.setCover, icon: 'success' });
      this.load();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  deletePhoto(photoId) {
    wx.showModal({
      title: this.data.txt.delete,
      content: this.data.txt.deleteConfirm,
      confirmText: t('common.confirm'),
      cancelText: t('common.cancel'),
      success: (res) => {
        if (!res.confirm) return;
        callApi('deletePhoto', { catId: this.data.catId, photoId })
          .then(() => {
            wx.showToast({ title: t('photo.deleted'), icon: 'success' });
            this.load();
          })
          .catch((e) => wx.showToast({ title: t(keyForError(e)), icon: 'none' }));
      },
    });
  },

  onBack() {
    wx.navigateBack({
      fail() {
        wx.reLaunch({ url: '/pages/index/index' });
      },
    });
  },
});
