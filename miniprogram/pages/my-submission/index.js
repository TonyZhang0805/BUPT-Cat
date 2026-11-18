const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { resolveTempUrls } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');
const { breedLabel } = require('../../utils/breeds');
const { relationLabel } = require('../../utils/relations');
const photoMonth = require('../../utils/photo-month');

const STATUS_KEYS = { pending: 'status.pending', approved: 'status.approved', rejected: 'status.rejected' };
const TYPE_KEYS = { new: 'my.type.new', photo: 'my.type.photo' };
const CAMPUS_KEYS = { xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

function campusLabel(campus) {
  return t(CAMPUS_KEYS[campus] || CAMPUS_KEYS.xitucheng);
}

function buildText() {
  return {
    title: t('my.submissionDetail'),
    type: t('my.filterType'),
    status: t('my.currentStatus'),
    reason: t('my.rejectReason'),
    photos: t('cat.photos'),
    noPhoto: t('my.noPhoto'),
    photoMonth: t('my.photoMonth'),
    relations: t('cat.relations'),
    none: t('common.none'),
    edit: t('my.editSubmission'),
    replacePhoto: t('my.replacePhoto'),
    deleteSubmission: t('my.deleteSubmission'),
    deleteTitle: t('my.deleteTitle'),
    deleteContent: t('my.deleteContent'),
    deleteSuccess: t('my.deleteSuccess'),
    confirmDelete: t('common.delete'),
    cancel: t('common.cancel'),
    viewCat: t('my.viewDetail'),
    editHint: t('my.editHint'),
    loading: t('common.loading'),
    retry: t('common.retry'),
  };
}

Page({
  data: {
    catId: '',
    photoId: '',
    txt: {},
    loading: true,
    loadError: '',
    type: 'new',
    status: 'pending',
    typeLabel: '',
    statusLabel: '',
    catName: '',
    campusLabel: '',
    fields: [],
    relations: [],
    photos: [],
    photoUrl: '',
    photoMonthLabel: '',
    rejectReason: '',
    canEdit: false,
    canDelete: false,
  },

  onLoad(query) {
    this.setData({
      catId: (query && query.catId) || '',
      photoId: (query && query.photoId) || '',
      txt: buildText(),
    });
    this.load();
  },

  // 从编辑页返回：重新拉取，展示更新后的提交内容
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
    if (!this.data.catId) {
      this.setData({ loading: false, loadError: t('err.cat.notFound') });
      return;
    }
    this.setData({ loading: true, loadError: '' });
    try {
      const res = await callApi('getMySubmission', {
        catId: this.data.catId,
        photoId: this.data.photoId || undefined,
      });
      this.raw = res || {};
      const fileIds = [];
      if (this.raw.photo && this.raw.photo.fileId) fileIds.push(this.raw.photo.fileId);
      ((this.raw.cat && this.raw.cat.photos) || []).forEach((photo) => fileIds.push(photo.fileId));
      this.urlMap = await resolveTempUrls(fileIds);
      this.setData({ loading: false, loadError: '' });
      this.applyData();
    } catch (e) {
      this.setData({ loading: false, loadError: t(keyForError(e)) });
    }
  },

  applyData() {
    const raw = this.raw;
    if (!raw) return;
    const type = raw.type || 'new';
    const status = raw.status || 'pending';
    const cat = raw.cat || {};
    const labels = {
      name: t('form.name'),
      campus: t('form.campus'),
      sex: t('form.sex'),
      breed: t('form.breed'),
      birth: t('form.birth'),
      intro: t('form.intro'),
      personality: t('form.personality'),
    };
    const fields = [];
    if (type !== 'photo') {
      fields.push({ key: 'name', label: labels.name, value: cat.name || this.data.txt.none });
      fields.push({ key: 'campus', label: labels.campus, value: campusLabel(cat.campus) });
      fields.push({
        key: 'sex',
        label: labels.sex,
        value: cat.sex ? t(`cat.sex.${cat.sex}`) : t('cat.sex.unknown'),
      });
      fields.push({
        key: 'breed',
        label: labels.breed,
        value: cat.breed ? breedLabel(cat.breed) : this.data.txt.none,
      });
      fields.push({
        key: 'birth',
        label: labels.birth,
        value:
          cat.birthYear && cat.birthMonth
            ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth })
            : this.data.txt.none,
      });
      fields.push({ key: 'intro', label: labels.intro, value: cat.intro || this.data.txt.none });
      const tags = (cat.personalityTags || []).map((tag) => tagLabel(tag));
      fields.push({
        key: 'personality',
        label: labels.personality,
        value: tags.length ? tags.join(' / ') : this.data.txt.none,
      });
    }

    const urlMap = this.urlMap || {};
    const photos = ((cat.photos || []))
      .filter((photo) => photo)
      .map((photo) => ({
        photoId: photo.photoId,
        url: urlMap[photo.fileId] || '',
        pending: photo.status !== 'approved',
        monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
      }))
      .filter((photo) => !!photo.url);

    let photoUrl = '';
    let photoMonthLabel = '';
    if (type === 'photo' && raw.photo) {
      photoUrl = urlMap[raw.photo.fileId] || '';
      photoMonthLabel = photoMonth.isValidMonth(raw.photo.takenMonth)
        ? photoMonth.monthLabel(raw.photo.takenMonth)
        : '';
    }

    this.setData({
      type,
      status,
      typeLabel: t(TYPE_KEYS[type] || TYPE_KEYS.new),
      statusLabel: t(STATUS_KEYS[status] || STATUS_KEYS.pending),
      catName: cat.name || '',
      campusLabel: type === 'photo' ? campusLabel(cat.campus) : '',
      fields,
      relations: (raw.relations || []).map((rel) => ({
        catId: rel.catId,
        name: rel.name,
        typeLabel: relationLabel(rel.type),
      })),
      photos,
      photoUrl,
      photoMonthLabel,
      rejectReason: (raw.cat && raw.cat.rejectReason) || (raw.photo && raw.photo.rejectReason) || '',
      canEdit: !!raw.canEdit,
      canDelete: !!raw.canDelete,
    });
  },

  onPreview(e) {
    const index = Number(e.currentTarget.dataset.index) || 0;
    const list = this.data.photos || [];
    const target = list[index];
    const urls = list.map((photo) => photo.url).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({ urls, current: (target && target.url) || urls[0] });
  },

  onPreviewFocus() {
    if (!this.data.photoUrl) return;
    wx.previewImage({ urls: [this.data.photoUrl], current: this.data.photoUrl });
  },

  onEdit() {
    if (!this.data.canEdit) return;
    if (this.data.type === 'photo') {
      const cat = (this.raw && this.raw.cat) || {};
      wx.navigateTo({
        url:
          `/pages/photo-upload/index?catId=${this.data.catId}` +
          `&replacePhotoId=${this.data.photoId}` +
          `&name=${encodeURIComponent(cat.name || '')}` +
          `&takenMonth=${encodeURIComponent(
            (this.raw && this.raw.photo && this.raw.photo.takenMonth) || photoMonth.currentMonth()
          )}`,
      });
      return;
    }
    wx.navigateTo({ url: `/pages/submit/index?id=${this.data.catId}&from=my` });
  },

  // 提交者删除自己的待审/被驳回提交：管理员侧不再需要审核
  onDelete() {
    if (!this.data.canDelete) return;
    wx.showModal({
      title: this.data.txt.deleteTitle,
      content: this.data.txt.deleteContent,
      confirmText: this.data.txt.confirmDelete,
      cancelText: this.data.txt.cancel,
      confirmColor: '#b4453c',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await callApi('deleteMySubmission', {
            catId: this.data.catId,
            photoId: this.data.type === 'photo' ? this.data.photoId : undefined,
          });
          wx.showToast({ title: this.data.txt.deleteSuccess, icon: 'success' });
          setTimeout(() => wx.navigateBack(), 700);
        } catch (e) {
          wx.showToast({ title: t(keyForError(e)), icon: 'none' });
        }
      },
    });
  },

  onViewCat() {
    if (!this.data.catId) return;
    wx.navigateTo({ url: `/pages/detail/index?id=${this.data.catId}` });
  },

  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
