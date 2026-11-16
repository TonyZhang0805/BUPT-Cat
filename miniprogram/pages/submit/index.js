const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { tagOptions } = require('../../utils/tags');
const CAMPUSES = ['xitucheng', 'shahe'];
const SEX_VALUES = [null, 'male', 'female'];
const YEARS = [];
for (let y = 2026; y >= 2010; y -= 1) YEARS.push(y);
const MONTHS = [];
for (let m = 1; m <= 12; m += 1) MONTHS.push(m);

function buildText() {
  return {
    title: t('submit.title'),
    name: t('form.name'),
    campus: t('form.campus'),
    birthYear: t('form.birthYear'),
    birthMonth: t('form.birthMonth'),
    intro: t('form.intro'),
    personality: t('form.personality'),
    tagHint: t('form.tagHint'),
    sex: t('form.sex'),
    location: t('form.location'),
    neutered: t('form.neutered'),
    adopted: t('form.adopted'),
    inCatStar: t('form.inCatStar'),
    submit: t('btn.submit'),
    hint: t('submit.photoHint'),
    sexHint: t('form.sexHint'),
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
    isAdmin: false,
    busy: false,
  },

  onLoad(query) {
    this.editId = (query && query.id) || '';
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
      txt: buildText(),
      sexLabels: [t('cat.sex.unknown'), t('cat.sex.male'), t('cat.sex.female')],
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
    if (this.data.busy) return;
    const form = this.data.form;
    const payload = {
      name: form.name,
      campus: CAMPUSES[form.campusIndex],
      birthYear: YEARS[form.birthYearIndex],
      birthMonth: MONTHS[form.birthMonthIndex],
      sex: SEX_VALUES[form.sexIndex],
      intro: form.intro,
      personalityTags: form.tags,
    };
    if (this.data.isAdmin) {
      payload.location = form.location;
      payload.isNeutered = form.isNeutered;
      payload.isAdopted = form.isAdopted;
      payload.isInCatStar = form.isInCatStar;
    }

    this.setData({ busy: true });
    try {
      if (this.editId) {
        await callApi('updateCat', { id: this.editId, fields: payload });
        this.setData({ busy: false });
        wx.showToast({ title: t('form.submitSuccess'), icon: 'success' });
        setTimeout(() => wx.navigateBack(), 800);
        return;
      }
      await callApi('submitCat', payload);
      this.setData({ busy: false });
      wx.showToast({ title: t('form.submitSuccess'), icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      this.setData({ busy: false });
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
