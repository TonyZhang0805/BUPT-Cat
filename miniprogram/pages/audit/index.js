const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls, displayNickname } = require('../../utils/cats');
const photoMonth = require('../../utils/photo-month');
const submissionFilter = require('../../utils/submission-filter');
const { buildChips } = require('../../utils/chips');

const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };
const TYPE_KEYS = { new: 'my.type.new', photo: 'my.type.photo' };
const TYPE_FILTERS = [
  { key: 'all', labelKey: 'audit.typeAll' },
  { key: 'new', labelKey: 'my.type.new' },
  { key: 'photo', labelKey: 'my.type.photo' },
];

function campusLabel(campus) {
  return t(CAMPUS_KEYS[campus] || CAMPUS_KEYS.xitucheng);
}

function buildText() {
  return {
    title: t('audit.title'),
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
    search: t('audit.searchPlaceholder'),
    filterType: t('audit.filterType'),
    filterUser: t('audit.filterUser'),
    allUsers: t('audit.allUsers'),
    emptySearch: t('audit.emptySearch'),
    retry: t('common.retry'),
  };
}

Page({
  data: {
    txt: {},
    loadError: '',
    rawItems: [],
    items: [],
    counts: { newCats: 0, photos: 0, total: 0 },
    keyword: '',
    typeFilter: 'all',
    userFilter: 'all',
    typeTabs: [],
    userTabs: [],
    emptyText: '',
    totalLabel: '',
    busy: false,
  },

  onLoad() {
    this.raw = [];
    this.urlMap = {};
    this.counts = { newCats: 0, photos: 0, total: 0 };
    this.setData({ typeTabs: this.buildTypeTabs(this.data.typeFilter) });
    this.refreshLang();
    this.load();
  },

  onShow() {
    if (this.loadedOnce) this.load();
    this.loadedOnce = true;
  },

  refreshLang() {
    this.setData({
      txt: buildText(),
      typeTabs: this.buildTypeTabs(this.data.typeFilter),
      userTabs: this.buildUserTabs(this.data.userFilter),
    });
    this.applyData();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  // 显式传入 active：避免用 setData 之前的旧值构建 tabs（否则选中高亮会慢一拍）
  buildTypeTabs(activeKey) {
    const active = activeKey || 'all';
    return buildChips(
      TYPE_FILTERS.map((item) => ({ key: item.key, label: t(item.labelKey) })),
      active
    );
  },

  // 用户筛选选项：从当前待审条目里去重生成；提交者未知时用「未知」
  buildUserTabs(activeUser) {
    const active = activeUser || 'all';
    const seen = {};
    const defs = [{ key: 'all', label: t('audit.allUsers') }];
    (this.raw || []).forEach((item) => {
      const id = item.submitterId || 'unknown';
      if (seen[id]) return;
      seen[id] = true;
      defs.push({
        key: id,
        label: displayNickname(item.submitterName) || item.submitterName || t('common.none'),
      });
    });
    return buildChips(defs, active);
  },

  applyData() {
    const urlMap = this.urlMap || {};
    const items = (this.raw || []).map((item) => {
      const photoIds = Array.isArray(item.photoIds)
        ? item.photoIds
        : item.photoId
        ? [item.photoId]
        : [];
      return {
        ...item,
        photoIds,
        photoIdsText: photoIds.join(','),
        photoCountLabel:
          item.type === 'photo' && photoIds.length > 1 ? t('audit.photoCount', { n: photoIds.length }) : '',
        typeLabel: t(TYPE_KEYS[item.type] || TYPE_KEYS.new),
        campusLabel: campusLabel(item.campus),
        submitterLabel: displayNickname(item.submitterName) || item.submitterName || t('common.none'),
        monthLabel: photoMonth.isValidMonth(item.takenMonth) ? photoMonth.monthLabel(item.takenMonth) : '',
        thumbUrl: (item.thumbFileId && urlMap[item.thumbFileId]) || '',
        key: `${item.type}:${item.catId}:${item.groupId || item.photoId || ''}`,
      };
    });
    this.decorated = items;
    this.applyFilter();
    const counts = this.counts || { newCats: 0, photos: 0, total: 0 };
    this.setData({ counts });
  },

  updateTotalLabel(filteredCount, filtering) {
    const total = (this.counts && this.counts.total) || 0;
    if (filtering) {
      this.setData({ totalLabel: t('audit.totalFiltered', { n: filteredCount }) });
    } else {
      this.setData({ totalLabel: t('audit.total', { n: total }) });
    }
  },

  applyFilter() {
    const options = {
      keyword: this.data.keyword,
      type: this.data.typeFilter,
      submitterId: this.data.userFilter,
    };
    const items = submissionFilter.filterSubmissions(this.decorated || [], options);
    const filtering = submissionFilter.isFiltering(options);
    this.setData({ items, emptyText: filtering ? this.data.txt.emptySearch : this.data.txt.empty });
    this.updateTotalLabel(items.length, filtering);
  },

  async load() {
    this.setData({ loadError: '' });
    try {
      const res = await callApi('listPending');
      this.raw = (res && res.items) || [];
      this.counts = (res && res.counts) || { newCats: 0, photos: 0, total: 0 };
      // 当前筛选的用户已没有待审条目时回到「全部用户」，避免卡在空列表且无高亮
      const activeUser = this.data.userFilter;
      if (activeUser !== 'all' && !this.raw.some((item) => (item.submitterId || 'unknown') === activeUser)) {
        this.setData({ userFilter: 'all' });
      }
      const fileIds = this.raw.map((item) => item.thumbFileId).filter(Boolean);
      this.urlMap = await resolveTempUrls(fileIds);
      this.setData({ userTabs: this.buildUserTabs(this.data.userFilter) });
      this.applyData();
    } catch (e) {
      // 加载失败与「确实没有待审」分开显示，避免管理员误以为没有审核任务（复查修复）
      this.setData({ loadError: t(keyForError(e)) });
    }
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value }, () => this.applyFilter());
  },

  onTypeTap(e) {
    const type = e.currentTarget.dataset.type;
    if (!type || type === this.data.typeFilter) return;
    this.setData({ typeFilter: type, typeTabs: this.buildTypeTabs(type) }, () => this.applyFilter());
  },

  onUserTap(e) {
    const user = e.currentTarget.dataset.user;
    if (!user || user === this.data.userFilter) return;
    this.setData({ userFilter: user, userTabs: this.buildUserTabs(user) }, () => this.applyFilter());
  },

  onRowTap(e) {
    const dataset = e.currentTarget.dataset;
    if (!dataset.type || !dataset.id) return;
    if (dataset.type === 'photo') {
      // 一次提交可能有多张待审照片：进详情页多选批量审核
      const photoIds = String(dataset.photos || '')
        .split(',')
        .filter(Boolean);
      let url = `/pages/review/index?type=photo&id=${dataset.id}`;
      if (photoIds.length) url += `&photos=${encodeURIComponent(photoIds.join(','))}`;
      else if (dataset.photo) url += `&photo=${dataset.photo}`;
      wx.navigateTo({ url });
      return;
    }
    wx.navigateTo({ url: `/pages/review/index?type=${dataset.type}&id=${dataset.id}` });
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

  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
