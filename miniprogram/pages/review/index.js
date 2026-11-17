const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');
const { breedLabel } = require('../../utils/breeds');
const { relationLabel } = require('../../utils/relations');
const photoMonth = require('../../utils/photo-month');
const photoReview = require('../../utils/photo-review');

const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

// 审核详情里展示的字段顺序（与提交表单一致）
const FIELD_ORDER = ['name', 'campus', 'sex', 'breed', 'birth', 'intro', 'personalityTags', 'location', 'isNeutered', 'isAdopted', 'isMissing', 'isInCatStar'];
const FIELD_LABEL_KEYS = {
  name: 'form.name',
  campus: 'form.campus',
  sex: 'form.sex',
  breed: 'form.breed',
  birth: 'form.birth',
  intro: 'form.intro',
  personalityTags: 'form.personality',
  location: 'form.location',
  isNeutered: 'form.neutered',
  isAdopted: 'form.adopted',
  isMissing: 'form.isMissing',
  isInCatStar: 'form.inCatStar',
};

// 照片审核路由参数：支持 photos=p1,p2,p3（一次提交多张）与旧版 photo=p1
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
    title: t('review.title'),
    typeNew: t('review.typeNew'),
    typeEdit: t('review.typeEdit'),
    typePhoto: t('review.typePhoto'),
    current: t('review.current'),
    proposed: t('review.proposed'),
    submitted: t('review.submitted'),
    approveConfirm: t('review.approveConfirm'),
    approvePhotoConfirm: t('review.approvePhotoConfirm'),
    rejectConfirm: t('review.rejectPhotoConfirm'),
    rejectPlaceholder: t('review.rejectPlaceholder'),
    alreadyHandled: t('review.alreadyHandled'),
    photoHint: t('review.photoHint'),
    photoUploader: t('audit.photoUploader'),
    takenMonth: t('photo.takenMonth'),
    relations: t('cat.relations'),
    photos: t('cat.photos'),
    noPhotos: t('cat.noPhotos'),
    pendingBadge: t('photo.pendingBadge'),
    rejectedBadge: t('status.rejected'),
    approve: t('btn.approve'),
    reject: t('btn.reject'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    none: t('common.none'),
    yes: t('common.yes'),
    no: t('common.no'),
    selectAll: t('review.selectAll'),
    deselectAll: t('review.deselectAll'),
    selectedCount: t('review.selectedCount'),
    batchHint: t('review.batchHint'),
    batchApproveConfirm: t('review.batchApproveConfirm'),
    batchRejectConfirm: t('review.batchRejectConfirm'),
    batchPartial: t('review.batchPartial'),
    preview: t('review.preview'),
    reviewing: t('review.reviewing'),
    approveSuccess: t('audit.approveSuccess'),
    rejectSuccess: t('audit.rejectSuccess'),
  };
}

Page({
  data: {
    txt: {},
    loadError: '',
    type: 'new',
    catName: '',
    campusLabel: '',
    uploader: '',
    fields: [],
    changes: [],
    relations: [],
    photoUrls: [],
    // 照片批量审核（type === 'photo'）
    photos: [],
    selectedCount: 0,
    allSelected: false,
    confirmApprove: false,
    rejecting: false,
    reason: '',
    busy: false,
  },

  onLoad(query) {
    const type = (query && query.type) || 'new';
    this.type = type === 'edit' || type === 'photo' ? type : 'new';
    this.catId = (query && query.id) || '';
    this.photoIds = parsePhotoIds(query);
    this.setData({ type: this.type });
    this.refreshLang();
    this.load();
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    if (this.type === 'photo') this.applyPhotoData();
    else this.applyData();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  valueFor(cat, key) {
    const txt = this.data.txt;
    if (!cat) return txt.none;
    if (key === 'campus') return t(CAMPUS_KEYS[cat.campus] || CAMPUS_KEYS.xitucheng);
    if (key === 'sex') return cat.sex ? t(`cat.sex.${cat.sex}`) : t('cat.sex.unknown');
    if (key === 'breed') return cat.breed ? breedLabel(cat.breed) : txt.none;
    if (key === 'isMissing') return cat.isMissing ? t('cat.missing') : txt.no;
    if (key === 'birth') {
      return cat.birthYear && cat.birthMonth
        ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth })
        : txt.none;
    }
    if (key === 'personalityTags') {
      const tags = Array.isArray(cat.personalityTags) ? cat.personalityTags : [];
      return tags.length ? tags.map((tag) => tagLabel(tag)).join(' / ') : txt.none;
    }
    if (key === 'isNeutered') return cat.isNeutered ? t('cat.neutered') : t('cat.notNeutered');
    if (key === 'isAdopted') return cat.isAdopted ? t('cat.adopted') : t('cat.notAdopted');
    if (key === 'isInCatStar') return cat.isInCatStar ? t('cat.inCatStar') : txt.no;
    const value = cat[key];
    return value === undefined || value === null || value === '' ? txt.none : String(value);
  },

  // 新提交 / 待审编辑：字段对照 + 照片墙
  applyData() {
    const cat = this.cat;
    const txt = this.data.txt;
    if (!cat) return;

    const fields = FIELD_ORDER.map((key) => ({
      key,
      label: t(FIELD_LABEL_KEYS[key]),
      value: this.valueFor(cat, key),
    }));

    // 待审编辑：只把改动的字段拎出来做「旧 → 新」对比
    let changes = [];
    const editFields = (cat.pendingEdit && cat.pendingEdit.fields) || null;
    if (this.type === 'edit' && editFields) {
      const merged = { ...cat, ...editFields };
      const keys = [];
      if (editFields.birthYear !== undefined || editFields.birthMonth !== undefined) keys.push('birth');
      FIELD_ORDER.forEach((key) => {
        if (key === 'birth') return;
        if (editFields[key] !== undefined) keys.push(key);
      });
      changes = keys
        .filter((key) => key in FIELD_LABEL_KEYS)
        .map((key) => ({
          key,
          label: t(FIELD_LABEL_KEYS[key]),
          current: this.valueFor(cat, key),
          next: this.valueFor(merged, key),
        }));
    }

    const urlMap = this.urlMap || {};
    const photoUrls = (cat.photos || []).map((photo) => ({
      photoId: photo.photoId,
      url: urlMap[photo.fileId] || '',
      pending: photo.status === 'pending',
      rejected: photo.status === 'rejected',
      monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
    }));
    const relations = (this.relations || []).map((rel) => ({
      catId: rel.catId,
      name: rel.name,
      typeLabel: relationLabel(rel.type),
    }));

    this.setData({
      catName: cat.name || '',
      campusLabel: t(CAMPUS_KEYS[cat.campus] || CAMPUS_KEYS.xitucheng),
      fields,
      changes,
      relations,
      photoUrls,
    });
  },

  // 照片批量审核：多选 + 放大 + 批量通过/驳回
  applyPhotoData() {
    const photoRows = this.photoRows || [];
    const photos = photoRows.map((photo) => ({
      photoId: photo.photoId,
      url: photo.url || '',
      monthLabel: photo.monthLabel || '',
      selected: !!photo.selected,
    }));
    const sync = photoReview.syncSelection(photos);
    this.setData({
      catName: this.catName || '',
      campusLabel: this.campusLabel || '',
      uploader: this.uploader || '',
      photos,
      selectedCount: sync.selectedCount,
      allSelected: sync.allSelected,
    });
  },

  async load() {
    if (!this.catId) {
      this.setData({ loadError: t('err.cat.notFound') });
      return;
    }
    try {
      if (this.type === 'photo') {
        await this.loadPhotoReview();
      } else {
        await this.loadCatReview();
      }
    } catch (e) {
      this.setData({ loadError: keyForError(e) ? t(keyForError(e)) : t('err.network') });
    }
  },

  async loadCatReview() {
    // audit: true 只对管理员生效：审核详情要读取待审档案/待审照片的原始内容
    const res = await callApi('getCat', { id: this.catId, audit: true });
    const cat = res.cat;
    this.cat = cat;
    this.relations = res.relations || [];
    const fileIds = (cat.photos || []).map((photo) => photo.fileId);
    this.urlMap = await resolveTempUrls(fileIds);
    this.setData({ loadError: '' });
    this.applyData();
  },

  async loadPhotoReview() {
    const res = await callApi('getPhotoReview', { catId: this.catId, photoIds: this.photoIds });
    const photos = (res && res.photos) || [];
    const urlMap = await resolveTempUrls(photos.map((photo) => photo.fileId));
    this.catName = (res && res.cat && res.cat.name) || '';
    this.campusLabel = t(CAMPUS_KEYS[res && res.cat && res.cat.campus] || CAMPUS_KEYS.xitucheng);
    this.uploader = (res && res.uploaderName) || '';
    // 单张（旧版直接点进来）默认选中；多张默认不选，避免误操作
    const preselected = photos.length === 1;
    this.photoRows = photos.map((photo) => ({
      photoId: photo.photoId,
      url: urlMap[photo.fileId] || '',
      monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
      selected: preselected,
    }));
    this.setData({ loadError: '' });
    this.applyPhotoData();
  },

  onPreview(e) {
    const index = Number(e.currentTarget.dataset.index) || 0;
    const urls = (this.data.photoUrls || []).map((photo) => photo.url).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({ urls, current: urls[index] || urls[0] });
  },

  // 点格子选中/取消（大热区）；点「放大」预览大图（catchtap 不触发选中）
  onTogglePhoto(e) {
    if (this.data.busy) return;
    const index = Number(e.currentTarget.dataset.index);
    const photos = (this.data.photos || []).slice();
    if (!(index >= 0 && index < photos.length)) return;
    photos[index] = { ...photos[index], selected: !photos[index].selected };
    const sync = photoReview.syncSelection(photos);
    this.setData({ photos, selectedCount: sync.selectedCount, allSelected: sync.allSelected });
  },

  onPreviewPhoto(e) {
    const index = Number(e.currentTarget.dataset.index);
    const urls = (this.data.photos || []).map((photo) => photo.url).filter(Boolean);
    if (!urls.length) return;
    const current = urls[index] || urls[0];
    wx.previewImage({ urls, current });
  },

  onToggleAll() {
    if (this.data.busy) return;
    const selectAll = !this.data.allSelected;
    const photos = (this.data.photos || []).map((photo) => ({ ...photo, selected: selectAll }));
    const sync = photoReview.syncSelection(photos);
    this.setData({ photos, selectedCount: sync.selectedCount, allSelected: sync.allSelected });
  },

  selectedPhotoIds() {
    return photoReview.selectedPhotoIds(this.data.photos);
  },

  onBatchApprove() {
    const ids = this.selectedPhotoIds();
    if (!ids.length) {
      wx.showToast({ title: t('err.audit.noSelection'), icon: 'none' });
      return;
    }
    wx.showModal({
      title: t('review.batchApproveConfirm', { n: ids.length }),
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      success: (res) => {
        if (res.confirm) this.doReview('approve', ids);
      },
    });
  },

  onBatchReject() {
    const ids = this.selectedPhotoIds();
    if (!ids.length) {
      wx.showToast({ title: t('err.audit.noSelection'), icon: 'none' });
      return;
    }
    wx.showModal({
      title: t('review.batchRejectConfirm', { n: ids.length }),
      content: this.data.txt.rejectConfirm,
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      confirmColor: '#b4453c',
      success: (res) => {
        if (res.confirm) this.doReview('reject', ids);
      },
    });
  },

  async doReview(action, photoIds) {
    if (this.data.busy) return;
    this.setData({ busy: true });
    wx.showLoading({ title: this.data.txt.reviewing, mask: true });
    try {
      const res = await callApi('reviewPhotos', { catId: this.catId, photoIds, action });
      wx.hideLoading();
      const done = (res.approved || 0) + (res.rejected || 0);
      // 本条目还剩多少张：页面上的张数 - 本次实际处理数（服务端 remaining 是整只猫的待审数，
      // 同一只猫可能还有别的批次，不能拿来判断本条目是否审完）
      const leftInGroup = Math.max(0, (this.data.photos || []).length - done);
      if (leftInGroup <= 0) {
        this.setData({ busy: false });
        wx.showToast({
          title: action === 'approve' ? this.data.txt.approveSuccess : this.data.txt.rejectSuccess,
          icon: 'success',
        });
        setTimeout(() => wx.navigateBack(), 700);
        return;
      }
      this.setData({ busy: false });
      wx.showToast({ title: t('review.batchPartial', { done, rest: leftInGroup }), icon: 'none' });
      await this.load();
    } catch (e) {
      wx.hideLoading();
      this.setData({ busy: false });
      wx.showToast({
        title: e && e.code === 'CONFLICT' ? this.data.txt.alreadyHandled : t(keyForError(e)),
        icon: 'none',
      });
      this.load();
    }
  },

  onApproveTap() {
    this.setData({ confirmApprove: true, rejecting: false });
  },

  onRejectTap() {
    this.setData({ rejecting: true, confirmApprove: false, reason: '' });
  },

  onCancel() {
    this.setData({ confirmApprove: false, rejecting: false });
  },

  onReasonInput(e) {
    this.setData({ reason: e.detail.value });
  },

  async onConfirmApprove() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      if (this.type === 'photo') {
        const ids = this.selectedPhotoIds();
        await callApi('reviewPhotos', { catId: this.catId, photoIds: ids, action: 'approve' });
      } else {
        await callApi('approve', { id: this.catId });
      }
      wx.showToast({ title: t('audit.approveSuccess'), icon: 'success' });
      this.finish();
    } catch (e) {
      this.setData({ busy: false });
      this.showError(e);
    }
  },

  async onConfirmReject() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      if (this.type === 'photo') {
        const ids = this.selectedPhotoIds();
        await callApi('reviewPhotos', { catId: this.catId, photoIds: ids, action: 'reject' });
      } else {
        await callApi('reject', { id: this.catId, reason: this.data.reason });
      }
      wx.showToast({ title: t('audit.rejectSuccess'), icon: 'success' });
      this.finish();
    } catch (e) {
      this.setData({ busy: false });
      this.showError(e);
    }
  },

  showError(e) {
    const txt = this.data.txt;
    wx.showToast({
      title: e && e.code === 'CONFLICT' ? txt.alreadyHandled : t(keyForError(e)),
      icon: 'none',
    });
  },

  finish() {
    this.setData({ busy: false, confirmApprove: false, rejecting: false });
    setTimeout(() => wx.navigateBack(), 400);
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },
});
