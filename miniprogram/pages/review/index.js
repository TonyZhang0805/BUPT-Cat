const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls, displayNickname } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');
const { breedLabel } = require('../../utils/breeds');
const { relationLabel } = require('../../utils/relations');
const photoMonth = require('../../utils/photo-month');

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
    approve: t('btn.approve'),
    reject: t('btn.reject'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    none: t('common.none'),
    yes: t('common.yes'),
    no: t('common.no'),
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
    focusPhotoUrl: '',
    focusPhotoMonth: '',
    confirmApprove: false,
    rejecting: false,
    reason: '',
    busy: false,
  },

  onLoad(query) {
    const type = (query && query.type) || 'new';
    this.type = type === 'edit' || type === 'photo' ? type : 'new';
    this.catId = (query && query.id) || '';
    this.photoId = (query && query.photo) || '';
    this.setData({ type: this.type });
    this.refreshLang();
    this.load();
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    this.applyData();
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
      pending: photo.status !== 'approved',
      monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
    }));
    const relations = ((this.relations || [])).map((rel) => ({
      catId: rel.catId,
      name: rel.name,
      typeLabel: relationLabel(rel.type),
    }));
    const focus = photoUrls.filter((photo) => photo.photoId === this.photoId)[0];
    const focusNicknames = (cat.photos || [])
      .filter((photo) => photo.photoId === this.photoId)
      .map((photo) => photo.uploaderNickname)
      .filter(Boolean);
    const anyNickname = (cat.photos || []).map((photo) => photo.uploaderNickname).filter(Boolean)[0];

    this.setData({
      catName: cat.name || '',
      campusLabel: t(CAMPUS_KEYS[cat.campus] || CAMPUS_KEYS.xitucheng),
      uploader: displayNickname(focusNicknames[0] || anyNickname) || '',
      fields,
      changes,
      relations,
      photoUrls,
      focusPhotoUrl: (focus && focus.url) || '',
      focusPhotoMonth: (focus && focus.monthLabel) || '',
    });
  },

  async load() {
    if (!this.catId) {
      this.setData({ loadError: t('err.cat.notFound') });
      return;
    }
    try {
      const res = await callApi('getCat', { id: this.catId });
      const cat = res.cat;
      this.cat = cat;
      this.relations = res.relations || [];
      const fileIds = (cat.photos || []).map((photo) => photo.fileId);
      this.urlMap = await resolveTempUrls(fileIds);
      this.setData({ loadError: '' });
      this.applyData();
    } catch (e) {
      this.setData({ loadError: t(keyForError(e)) });
    }
  },

  onPreview(e) {
    const index = Number(e.currentTarget.dataset.index) || 0;
    const urls = (this.data.photoUrls || []).map((photo) => photo.url).filter(Boolean);
    if (this.data.focusPhotoUrl) urls.unshift(this.data.focusPhotoUrl);
    if (!urls.length) return;
    wx.previewImage({ urls, current: urls[index] || urls[0] });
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
        await callApi('approvePhoto', { catId: this.catId, photoId: this.photoId });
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
        await callApi('rejectPhoto', { catId: this.catId, photoId: this.photoId });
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
