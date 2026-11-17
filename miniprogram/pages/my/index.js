const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { displayNickname } = require('../../utils/cats');
const photoMonth = require('../../utils/photo-month');
const submissionFilter = require('../../utils/submission-filter');
const { buildChips } = require('../../utils/chips');

const STATUS_KEYS = {
  pending: 'status.pending',
  reviewed: 'status.reviewed',
  approved: 'status.approved',
  rejected: 'status.rejected',
};
const TYPE_KEYS = { new: 'my.type.new', photo: 'my.type.photo', edit: 'my.type.edit' };
const TYPE_FILTERS = [
  { key: 'all', labelKey: 'my.typeAll' },
  { key: 'new', labelKey: 'my.type.new' },
  { key: 'photo', labelKey: 'my.type.photo' },
  { key: 'edit', labelKey: 'my.type.edit' },
];
const STATUS_FILTERS = [
  { key: 'all', labelKey: 'my.statusAll' },
  { key: 'pending', labelKey: 'status.pending' },
  { key: 'reviewed', labelKey: 'status.reviewed' },
  { key: 'approved', labelKey: 'status.approved' },
  { key: 'rejected', labelKey: 'status.rejected' },
];

const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

function campusLabel(campus) {
  return t(CAMPUS_KEYS[campus] || CAMPUS_KEYS.xitucheng);
}

function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function buildText() {
  return {
    title: t('me.mySubmissionsTitle'),
    empty: t('me.emptySubmissions'),
    reason: t('my.rejectReason'),
    search: t('my.searchPlaceholder'),
    filterType: t('my.filterType'),
    filterStatus: t('my.filterStatus'),
    emptySearch: t('my.emptySearch'),
    submitTime: t('my.submitTime'),
    photoMonth: t('my.photoMonth'),
    delete: t('common.delete'),
    deleteTitle: t('my.deleteTitle'),
    deleteContent: t('my.deleteContent'),
    deleteEditContent: t('my.deleteEditContent'),
    deleteSuccess: t('my.deleteSuccess'),
    deleteGroupTitle: t('my.deleteGroupTitle'),
    deleteGroupContent: t('my.deleteGroupContent'),
    cancel: t('common.cancel'),
  };
}

Page({
  data: {
    txt: {},
    rawItems: [],
    items: [],
    keyword: '',
    typeFilter: 'all',
    statusFilter: 'all',
    typeTabs: [],
    statusTabs: [],
    emptyText: '',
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
    this.setData({
      txt: buildText(),
      typeTabs: this.buildTabs(this.data.typeFilter),
      statusTabs: this.buildStatusTabs(this.data.statusFilter),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    this.decorate();
  },

  // 显式传入 active：避免用 setData 之前的旧值构建 tabs（否则选中高亮会慢一拍/切不过去）
  buildTabs(activeKey) {
    const active = activeKey || 'all';
    return buildChips(
      TYPE_FILTERS.map((item) => ({ key: item.key, label: t(item.labelKey) })),
      active
    );
  },

  buildStatusTabs(activeKey) {
    const active = activeKey || 'all';
    return buildChips(
      STATUS_FILTERS.map((item) => ({ key: item.key, label: t(item.labelKey) })),
      active
    );
  },

  decorate() {
    const items = (this.data.rawItems || []).map((item) => {
      const photoIds = Array.isArray(item.photoIds) ? item.photoIds : item.photoId ? [item.photoId] : [];
      const deletableIds = Array.isArray(item.deletableIds) ? item.deletableIds : [];
      return {
        ...item,
        photoIds,
        deletableIds,
        photoIdsText: photoIds.join(','),
        deletableIdsText: deletableIds.join(','),
        photoCountLabel:
          item.type === 'photo' && photoIds.length ? t('audit.photoCount', { n: photoIds.length }) : '',
        key: `${item.type}:${item.catId}:${item.groupId || item.photoId || ''}`,
        typeLabel: t(TYPE_KEYS[item.type] || TYPE_KEYS.new),
        statusLabel: t(STATUS_KEYS[item.status] || STATUS_KEYS.pending),
        campusLabel: campusLabel(item.campus),
        submitTimeLabel: formatDate(item.submittedAt),
        monthLabel: photoMonth.isValidMonth(item.takenMonth) ? photoMonth.monthLabel(item.takenMonth) : '',
        submitterLabel: displayNickname(item.submitterName) || item.submitterName || '',
      };
    });
    this.rawDecorated = items;
    this.applyFilter();
  },

  applyFilter() {
    const items = submissionFilter.filterSubmissions(this.rawDecorated || [], {
      keyword: this.data.keyword,
      type: this.data.typeFilter,
      status: this.data.statusFilter,
    });
    const filtering = submissionFilter.isFiltering({
      keyword: this.data.keyword,
      type: this.data.typeFilter,
      status: this.data.statusFilter,
    });
    this.setData({ items, emptyText: filtering ? this.data.txt.emptySearch : this.data.txt.empty });
  },

  async load() {
    try {
      const res = await callApi('listMySubmissions');
      this.setData({ rawItems: (res && res.items) || [] }, () => this.decorate());
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value }, () => this.applyFilter());
  },

  onTypeTap(e) {
    const type = e.currentTarget.dataset.type;
    if (!type || type === this.data.typeFilter) return;
    this.setData({ typeFilter: type, typeTabs: this.buildTabs(type) }, () => this.applyFilter());
  },

  onStatusTap(e) {
    const status = e.currentTarget.dataset.status;
    if (!status || status === this.data.statusFilter) return;
    this.setData({ statusFilter: status, statusTabs: this.buildStatusTabs(status) }, () => this.applyFilter());
  },

  onRowTap(e) {
    const dataset = e.currentTarget.dataset;
    if (!dataset.id) return;
    // 已通过的新猫直接看猫详情；照片提交进「照片提交」页（多张 + 各自审核状态）
    if (dataset.type === 'new' && dataset.status === 'approved') {
      wx.navigateTo({ url: `/pages/detail/index?id=${dataset.id}` });
      return;
    }
    if (dataset.type === 'photo') {
      const photoIds = String(dataset.photos || '')
        .split(',')
        .filter(Boolean);
      let url = `/pages/my-photos/index?catId=${dataset.id}`;
      if (photoIds.length) url += `&photos=${encodeURIComponent(photoIds.join(','))}`;
      else if (dataset.photo) url += `&photos=${dataset.photo}`;
      wx.navigateTo({ url });
      return;
    }
    wx.navigateTo({ url: `/pages/my-submission/index?catId=${dataset.id}` });
  },

  // 提交者删除自己的待审/被驳回提交（列表快捷入口）
  onDeleteTap(e) {
    const dataset = e.currentTarget.dataset;
    if (!dataset.id) return;
    const that = this;
    const isPhoto = dataset.type === 'photo';
    wx.showModal({
      title: isPhoto ? this.data.txt.deleteGroupTitle : this.data.txt.deleteTitle,
      content: isPhoto
        ? this.data.txt.deleteGroupContent
        : dataset.type === 'edit'
        ? this.data.txt.deleteEditContent
        : this.data.txt.deleteContent,
      confirmText: this.data.txt.delete,
      cancelText: this.data.txt.cancel,
      confirmColor: '#b4453c',
      success(res) {
        if (!res.confirm) return;
        that.deleteSubmission(dataset);
      },
    });
  },

  async deleteSubmission(dataset) {
    const payload = { catId: dataset.id };
    // 照片提交：整条删除 = 删除这组里所有未通过的照片（有已通过的不会出现整组删除入口）
    if (dataset.type === 'photo') {
      // 列表行内「删除」= 删除这组里所有未通过审核的照片
      payload.photoIds = String(dataset.deletable || '')
        .split(',')
        .filter(Boolean);
    }
    try {
      await callApi('deleteMySubmission', payload);
      wx.showToast({ title: this.data.txt.deleteSuccess, icon: 'success' });
      await this.load();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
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
