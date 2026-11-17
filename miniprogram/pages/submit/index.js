const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { tagOptions } = require('../../utils/tags');
const { preparePhoto } = require('../../utils/image');
const CAMPUSES = ['xitucheng', 'shahe'];
const SEX_VALUES = [null, 'male', 'female'];
// 出生年月是选填：下标 0 = 「不确定」→ 提交 null（见 owner 2026-11-17 要求）
const YEARS = [null];
for (let y = 2026; y >= 2010; y -= 1) YEARS.push(y);
const MONTHS = [null];
for (let m = 1; m <= 12; m += 1) MONTHS.push(m);

function buildText(isAdmin) {
  return {
    title: t('submit.title'),
    name: t('form.name'),
    campus: t('form.campus'),
    birthYear: t('form.birthYear'),
    birthMonth: t('form.birthMonth'),
    birthHint: t('form.birthHint'),
    intro: t('form.intro'),
    personality: t('form.personality'),
    tagHint: t('form.tagHint'),
    sex: t('form.sex'),
    location: t('form.location'),
    neutered: t('form.neutered'),
    adopted: t('form.adopted'),
    inCatStar: t('form.inCatStar'),
    submit: t('btn.submit'),
    // 管理员提交直接生效，文案不能再说「等待审核」
    hint: isAdmin ? t('submit.hintAdmin') : t('submit.photoHint'),
    sexHint: t('form.sexHint'),
    photoTitle: t('submit.photoTitle'),
    photoHintOne: t('submit.photoHintOne'),
    photoPick: t('submit.photoPick'),
    photoChange: t('submit.photoChange'),
    photoRemove: t('submit.photoRemove'),
    photoFailed: t('submit.photoFailed'),
  };
}

Page({
  data: {
    txt: {},
    form: {
      name: '',
      campusIndex: 0,
      birthYearIndex: 0,
      birthMonthIndex: 0,
      sexIndex: 0,
      intro: '',
      tags: [],
      location: '',
      isNeutered: false,
      isAdopted: false,
      isInCatStar: false,
    },
    campusLabels: [],
    sexLabels: [],
    tagOptions: [],
    years: YEARS,
    months: MONTHS,
    yearLabels: [],
    monthLabels: [],
    isAdmin: false,
    isEdit: false,
    // 提交时可选填一张照片：本地预览 + 提交时才上传
    photoPreview: '',
    photoTempFile: null,
    busy: false,
  },

  onLoad(query) {
    this.editId = (query && query.id) || '';
    // 未登录不进入表单：填完再登录会被 reLaunch 掉，已填内容全丢
    if (!getToken()) {
      wx.showToast({ title: t('err.UNAUTHORIZED'), icon: 'none' });
      setTimeout(() => {
        const pages = getCurrentPages();
        if (pages.length > 1) wx.navigateBack();
        else wx.reLaunch({ url: '/pages/login/index' });
      }, 600);
      return;
    }
    this.setData({ isEdit: !!this.editId });
    const user = getApp().globalData.user;
    const isAdmin = !!user && (user.role === 'admin' || user.role === 'owner');
    this.setData({
      isAdmin,
      campusLabels: [t('submit.campusXitucheng'), t('submit.campusShahe')],
      sexLabels: [t('cat.sex.unknown'), t('cat.sex.male'), t('cat.sex.female')],
      tagOptions: tagOptions([]),
    });
    this.refreshLang();
    if (this.editId) this.loadForEdit();
  },

  async loadForEdit() {
    try {
      const { cat } = await callApi('getCat', { id: this.editId });
      const yearIndex = Math.max(0, YEARS.indexOf(cat.birthYear));
      const monthIndex = Math.max(0, MONTHS.indexOf(cat.birthMonth));
      const sexIndex = Math.max(0, SEX_VALUES.indexOf(cat.sex));
      this.setData({
        titleKey: 'submit.editTitle',
        form: {
          name: cat.name || '',
          campusIndex: Math.max(0, CAMPUSES.indexOf(cat.campus)),
          birthYearIndex: yearIndex,
          birthMonthIndex: monthIndex,
          sexIndex,
          intro: cat.intro || '',
          tags: (cat.personalityTags || []).slice(),
          location: cat.location || '',
          isNeutered: !!cat.isNeutered,
          isAdopted: !!cat.isAdopted,
          isInCatStar: !!cat.isInCatStar,
        },
        tagOptions: tagOptions(cat.personalityTags || []),
      });
      const nav = this.selectComponent('#nav');
      if (nav && nav.refreshLang) nav.refreshLang();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  refreshLang() {
    this.setData({
      titleKey: this.editId ? 'submit.editTitle' : 'submit.title',
      txt: buildText(this.data.isAdmin),
      campusLabels: [t('submit.campusXitucheng'), t('submit.campusShahe')],
      sexLabels: [t('cat.sex.unknown'), t('cat.sex.male'), t('cat.sex.female')],
      yearLabels: YEARS.map((year) => (year === null ? t('form.birthUnknown') : String(year))),
      monthLabels: MONTHS.map((month) => (month === null ? t('form.birthUnknown') : String(month))),
      tagOptions: tagOptions(this.data.form.tags),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onPicker(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: Number(e.detail.value) });
  },

  // 选填照片：压缩与上传都放到提交时做（用户可能中途取消）
  onChooseSubmitPhoto() {
    if (this.data.busy) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file) return;
        this.setData({ photoTempFile: file, photoPreview: file.tempFilePath });
      },
    });
  },

  onRemovePhoto() {
    this.setData({ photoTempFile: null, photoPreview: '' });
  },

  // 压缩 + 上传到云存储，返回 { fileId, size }
  async uploadSubmitPhoto() {
    const file = this.data.photoTempFile;
    if (!file) return null;
    const prepared = await preparePhoto(file);
    const up = await wx.cloud.uploadFile({
      cloudPath: `cats/pending/${Date.now()}.jpg`,
      filePath: prepared.tempFilePath,
    });
    return { fileId: up.fileID, size: prepared.size };
  },

  onToggle(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: !this.data.form[field] });
  },

  // 点一下选中（深色），再点一下取消（浅色）
  onToggleTag(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    const tags = this.data.form.tags.slice();
    const idx = tags.indexOf(key);
    if (idx >= 0) tags.splice(idx, 1);
    else tags.push(key);
    this.setData({ 'form.tags': tags, tagOptions: tagOptions(tags) });
  },

  async onSubmit() {
    if (!getToken()) {
      wx.showToast({ title: t('err.UNAUTHORIZED'), icon: 'none' });
      return;
    }
    if (this.data.busy) return;
    const form = this.data.form;
    // 出生年月选填：年或月任意一个为「不确定」→ 都按 null 提交（避免半截数据）
    let birthYear = YEARS[form.birthYearIndex];
    let birthMonth = MONTHS[form.birthMonthIndex];
    if (birthYear === null || birthMonth === null) {
      birthYear = null;
      birthMonth = null;
    }
    const payload = {
      name: form.name,
      campus: CAMPUSES[form.campusIndex],
      birthYear,
      birthMonth,
      intro: form.intro,
      personalityTags: form.tags,
    };
    // 性别：新建时所有人可填；编辑时只有管理员能改。普通用户编辑不发送 sex，
    // 服务端同样会剔除，避免「改了没生效」的假象
    if (!this.editId || this.data.isAdmin) payload.sex = SEX_VALUES[form.sexIndex];
    // 三个状态位：提交新猫时所有人都能填；编辑时只有管理员能改（服务端同样兜底）
    if (!this.editId || this.data.isAdmin) {
      payload.isNeutered = form.isNeutered;
      payload.isAdopted = form.isAdopted;
      payload.isInCatStar = form.isInCatStar;
    }
    // 出没地点始终只有管理员能填
    if (this.data.isAdmin) payload.location = form.location;

    this.setData({ busy: true });
    wx.showLoading({ title: t('common.loading'), mask: true });
    try {
      // 新建时把选填照片一起带上去（编辑模式的照片在详情页管理）
      if (!this.editId && this.data.photoTempFile) {
        try {
          const uploaded = await this.uploadSubmitPhoto();
          if (uploaded) {
            payload.photoFileId = uploaded.fileId;
            payload.photoSize = uploaded.size;
          }
        } catch (e) {
          this.setData({ busy: false });
          wx.hideLoading();
          wx.showToast({ title: this.data.txt.photoFailed, icon: 'none' });
          return;
        }
      }

      if (this.editId) {
        await callApi('updateCat', { id: this.editId, fields: payload });
        this.setData({ busy: false });
        wx.hideLoading();
        wx.showToast({
          title: this.data.isAdmin ? t('submit.successAdmin') : t('form.submitSuccess'),
          icon: 'success',
        });
        setTimeout(() => wx.navigateBack(), 800);
        return;
      }
      await callApi('submitCat', payload);
      this.setData({ busy: false });
      wx.hideLoading();
      wx.showToast({
        title: this.data.isAdmin ? t('submit.successAdmin') : t('form.submitSuccess'),
        icon: 'success',
      });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      this.setData({ busy: false });
      wx.hideLoading();
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },
  // 下拉刷新：编辑模式下重新拉一次档案（新建模式无数据可刷，直接收起）
  async onPullDownRefresh() {
    try {
      if (this.editId) await this.loadForEdit();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
