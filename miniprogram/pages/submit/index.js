const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { tagOptions } = require('../../utils/tags');
const { preparePhoto } = require('../../utils/image');
const { resolveTempUrls, PLACEHOLDER } = require('../../utils/cats');
const breedUtil = require('../../utils/breeds');
const relationUtil = require('../../utils/relations');
const photoMonth = require('../../utils/photo-month');
const photoEdit = require('../../utils/photo-edit');

const CAMPUSES = ['xitucheng', 'shahe'];
const SEX_VALUES = [null, 'male', 'female'];
// 出生年月是选填：下标 0 = 「不确定」→ 提交 null（见 owner 2026-11-17 要求）
const YEARS = [null];
for (let y = 2026; y >= 2010; y -= 1) YEARS.push(y);
const MONTHS = [null];
for (let m = 1; m <= 12; m += 1) MONTHS.push(m);

const CAMPUS_LABEL_KEYS = { xitucheng: 'submit.campusXitucheng', shahe: 'submit.campusShahe' };

function campusLabel(campus) {
  return t(CAMPUS_LABEL_KEYS[campus] || CAMPUS_LABEL_KEYS.xitucheng);
}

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
    breed: t('form.breed'),
    breedHint: t('form.breedHint'),
    location: t('form.location'),
    neutered: t('form.neutered'),
    adopted: t('form.adopted'),
    inCatStar: t('form.inCatStar'),
    isMissing: t('form.isMissing'),
    submit: t('btn.submit'),
    resubmit: t('submit.resubmit'),
    myHint: t('submit.myHint'),
    photoReplace: t('submit.photoReplace'),
    // 管理员提交直接生效，文案不能再说「等待审核」
    hint: isAdmin ? t('submit.hintAdmin') : t('submit.photoHint'),
    sexHint: t('form.sexHint'),
    photoTitle: t('submit.photoTitle'),
    photoHintOne: t('submit.photoHintOne'),
    photoPick: t('submit.photoPick'),
    photoEditHint: t('submit.photoEditHint'),
    photoReplacing: t('submit.photoReplacing'),
    photoChange: t('submit.photoChange'),
    photoRemove: t('submit.photoRemove'),
    photoFailed: t('submit.photoFailed'),
    takenMonth: t('photo.takenMonth'),
    takenMonthHint: t('submit.photoMonthHint'),
    // 关系编辑区
    relation: t('form.relation'),
    relationHint: t('form.relationHint'),
    relationEmpty: t('form.relationEmpty'),
    addRelation: t('form.addRelation'),
    relationRemove: t('form.relationRemove'),
    relationTarget: t('form.relationTarget'),
    relationType: t('form.relationType'),
    relationNoOptions: t('form.relationNoOptions'),
    relationSave: t('form.relationSave'),
    relationEditTitle: t('form.relationEditTitle'),
    edit: t('form.relationEdit'),
    relationCampusAll: t('form.relationCampusAll'),
    loading: t('common.loading'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    delete: t('common.delete'),
  };
}

function emptyForm() {
  return {
    name: '',
    campusIndex: 0,
    birthYearIndex: 0,
    birthMonthIndex: 0,
    sexIndex: 0,
    breed: null,
    breedGroupIndex: 0,
    breedKeyIndex: 0,
    intro: '',
    tags: [],
    location: '',
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
  };
}

Page({
  data: {
    txt: {},
    form: emptyForm(),
    campusLabels: [],
    sexLabels: [],
    tagOptions: [],
    years: YEARS,
    months: MONTHS,
    yearLabels: [],
    monthLabels: [],
    // 两级品种选择器（multiSelector：大类 / 品种）
    breedRange: [[], []],
    breedPickerValue: [0, 0],
    breedLabelText: '',
    isAdmin: false,
    isEdit: false,
    isMySubmission: false,
    existingPhotos: [],
    // 提交时可选填一张照片：本地预览 + 提交时才上传
    photoPreview: '',
    photoTempFile: null,
    replacePhotoId: '',
    // 我的提交编辑：单张照片槽位的显隐（删光原照片后重新出现添加入口）
    photoSlot: { showExisting: false, canAdd: true, showPreview: false, showMonth: true },
    // 提交照片的拍摄月份：默认本月（PRD v2.2）
    photoTakenMonth: '',
    photoTakenMonthLabel: '',
    currentMonth: '',
    busy: false,
    // 猫际关系编辑（F27/F28）
    relations: [],
    relSheetVisible: false,
    relCampus: 'form', // form = 跟表单校区；all = 全部校区
    relCampusTabs: [],
    relOptions: [],
    relOptionsLoading: false,
    relSelectedCatId: '',
    relSelectedName: '',
    relSelectedType: '',
    relTypeOptions: [],
    relEditingExisting: false,
  },

  onLoad(query) {
    this.editId = (query && query.id) || '';
    this.fromMy = !!(query && query.from === 'my');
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
    const month = photoMonth.currentMonth();
    this.setData({
      isEdit: !!this.editId,
      isMySubmission: this.fromMy && !!this.editId,
      photoTakenMonth: month,
      photoTakenMonthLabel: photoMonth.monthLabel(month),
      currentMonth: month,
    });
    const user = getApp().globalData.user;
    const isAdmin = !!user && (user.role === 'admin' || user.role === 'owner');
    this.setData({
      isAdmin,
      campusLabels: CAMPUSES.map(campusLabel),
      sexLabels: [t('cat.sex.unknown'), t('cat.sex.male'), t('cat.sex.female')],
      tagOptions: tagOptions([]),
    });
    this.refreshLang();
    if (this.editId) {
      if (this.fromMy) this.loadMySubmissionForEdit();
      else this.loadForEdit();
    }
  },

  async loadForEdit() {
    try {
      const res = await callApi('getCat', { id: this.editId });
      let cat = res.cat;
      // 普通用户编辑自己的已通过猫：表单要回填「上一次待审编辑」的内容，
      // 否则再提交会把用户自己刚改的内容覆盖回旧值。
      if (!this.data.isAdmin && cat && cat._id) {
        try {
          const mine = await callApi('getMySubmission', { catId: cat._id });
          if (mine && mine.pendingEdit && mine.pendingEdit.fields) {
            cat = { ...cat, ...mine.pendingEdit.fields };
          }
        } catch (e) {
          /* 不是本人投稿时保持 getCat 结果 */
        }
      }
      // 服务端把 relations 作为 getCat 的顶层字段返回（不是 cat.relations）；兼容老形状
      const catRelations = (res && res.relations) || cat.relations || [];
      const yearIndex = Math.max(0, YEARS.indexOf(cat.birthYear));
      const monthIndex = Math.max(0, MONTHS.indexOf(cat.birthMonth));
      const sexIndex = Math.max(0, SEX_VALUES.indexOf(cat.sex));
      const breed = breedUtil.isValidBreed(cat.breed) ? (cat.breed || null) : null;
      const pos = breedUtil.pickerValueOf(breed);
      const relations = catRelations.map((rel) => ({
        catId: rel.catId,
        name: rel.name,
        campus: rel.campus,
        sex: rel.sex,
        type: rel.type,
        coverFileId: rel.coverFileId || null,
        coverUrl: '',
      }));
      // 关系卡头像：批量换临时链接
      const coverFileIds = relations.map((rel) => rel.coverFileId).filter(Boolean);
      if (coverFileIds.length) {
        const urlMap = await resolveTempUrls(coverFileIds);
        relations.forEach((rel) => {
          rel.coverUrl = (rel.coverFileId && urlMap[rel.coverFileId]) || PLACEHOLDER;
        });
      } else {
        relations.forEach((rel) => {
          rel.coverUrl = PLACEHOLDER;
        });
      }
      this.setData({
        titleKey: 'submit.editTitle',
        form: {
          name: cat.name || '',
          campusIndex: Math.max(0, CAMPUSES.indexOf(cat.campus)),
          birthYearIndex: yearIndex,
          birthMonthIndex: monthIndex,
          sexIndex,
          breed,
          breedGroupIndex: pos.groupIndex,
          breedKeyIndex: pos.keyIndex,
          intro: cat.intro || '',
          tags: (cat.personalityTags || []).slice(),
          location: cat.location || '',
          isNeutered: !!cat.isNeutered,
          isAdopted: !!cat.isAdopted,
          isInCatStar: !!cat.isInCatStar,
          isMissing: !!cat.isMissing,
        },
        breedRange: breedUtil.pickerRange(pos.groupIndex),
        breedPickerValue: [pos.groupIndex, pos.keyIndex],
        breedLabelText: breedUtil.breedLabel(breed) || t('breed.unknown'),
        relations,
        tagOptions: tagOptions(cat.personalityTags || []),
      });
      // 编辑档案的校区可能在表单加载后才回填：关系弹层的校区 tab 要跟着重算
      this.setData({ relCampusTabs: this.buildRelCampusTabs() });
      this.decorateRelations(relations);
      const nav = this.selectComponent('#nav');
      if (nav && nav.refreshLang) nav.refreshLang();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 从「我的提交」进入：读自己的待审/被驳回新猫，允许修改全部字段、关系与照片。
  async loadMySubmissionForEdit() {
    try {
      const res = await callApi('getMySubmission', { catId: this.editId });
      const cat = (res && res.cat) || {};
      const catRelations = (res && res.relations) || [];
      const yearIndex = Math.max(0, YEARS.indexOf(cat.birthYear));
      const monthIndex = Math.max(0, MONTHS.indexOf(cat.birthMonth));
      const sexIndex = Math.max(0, SEX_VALUES.indexOf(cat.sex));
      const breed = breedUtil.isValidBreed(cat.breed) ? (cat.breed || null) : null;
      const pos = breedUtil.pickerValueOf(breed);
      const relations = catRelations.map((rel) => ({
        catId: rel.catId,
        name: rel.name,
        campus: rel.campus,
        sex: rel.sex,
        type: rel.type,
        coverFileId: rel.coverFileId || null,
        coverUrl: '',
      }));
      const coverFileIds = relations.map((rel) => rel.coverFileId).filter(Boolean);
      if (coverFileIds.length) {
        const urlMap = await resolveTempUrls(coverFileIds);
        relations.forEach((rel) => {
          rel.coverUrl = (rel.coverFileId && urlMap[rel.coverFileId]) || PLACEHOLDER;
        });
      } else {
        relations.forEach((rel) => {
          rel.coverUrl = PLACEHOLDER;
        });
      }
      const photos = (cat.photos || []).filter((photo) => photo && photo.fileId);
      const photoUrlMap = await resolveTempUrls(photos.map((photo) => photo.fileId));
      const existingPhotos = photos
        .map((photo) => ({
          photoId: photo.photoId,
          url: photoUrlMap[photo.fileId] || '',
          takenMonth: photo.takenMonth || '',
          monthLabel: photoMonth.isValidMonth(photo.takenMonth) ? photoMonth.monthLabel(photo.takenMonth) : '',
        }));
      const month =
        (existingPhotos.filter((photo) => photoMonth.isValidMonth(photo.takenMonth))[0] || {}).takenMonth ||
        photoMonth.currentMonth();
      this.setData({
        titleKey: 'submit.editMySubmissionTitle',
        form: {
          name: cat.name || '',
          campusIndex: Math.max(0, CAMPUSES.indexOf(cat.campus)),
          birthYearIndex: yearIndex,
          birthMonthIndex: monthIndex,
          sexIndex,
          breed,
          breedGroupIndex: pos.groupIndex,
          breedKeyIndex: pos.keyIndex,
          intro: cat.intro || '',
          tags: (cat.personalityTags || []).slice(),
          location: cat.location || '',
          isNeutered: !!cat.isNeutered,
          isAdopted: !!cat.isAdopted,
          isInCatStar: !!cat.isInCatStar,
          isMissing: !!cat.isMissing,
        },
        breedRange: breedUtil.pickerRange(pos.groupIndex),
        breedPickerValue: [pos.groupIndex, pos.keyIndex],
        breedLabelText: breedUtil.breedLabel(breed) || t('breed.unknown'),
        relations,
        existingPhotos,
        replacePhotoId: '',
        photoTakenMonth: month,
        photoTakenMonthLabel: photoMonth.monthLabel(month),
        tagOptions: tagOptions(cat.personalityTags || []),
      });
      this.setData({ relCampusTabs: this.buildRelCampusTabs() });
      this.refreshPhotoSlot();
      this.decorateRelations(relations);
      const nav = this.selectComponent('#nav');
      if (nav && nav.refreshLang) nav.refreshLang();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 照片槽位显隐：有原图显示原图/更换，删光后重新出现添加入口（owner 2026-11-17）
  refreshPhotoSlot() {
    this.setData({
      photoSlot: photoEdit.photoEditState({
        isMySubmission: this.data.isMySubmission,
        existingPhotos: this.data.existingPhotos,
        photoPreview: this.data.photoPreview,
      }),
    });
  },

  refreshLang() {
    const form = this.data.form;
    this.setData({
      titleKey: this.editId ? 'submit.editTitle' : 'submit.title',
      txt: buildText(this.data.isAdmin),
      campusLabels: CAMPUSES.map(campusLabel),
      sexLabels: [t('cat.sex.unknown'), t('cat.sex.male'), t('cat.sex.female')],
      yearLabels: YEARS.map((year) => (year === null ? t('form.birthUnknown') : String(year))),
      monthLabels: MONTHS.map((month) => (month === null ? t('form.birthUnknown') : String(month))),
      tagOptions: tagOptions(form.tags),
      breedRange: breedUtil.pickerRange(form.breedGroupIndex),
      breedLabelText: breedUtil.breedLabel(form.breed) || t('breed.unknown'),
      photoTakenMonthLabel: photoMonth.monthLabel(this.data.photoTakenMonth || photoMonth.currentMonth()),
      relCampusTabs: this.buildRelCampusTabs(),
    });
    if (this.data.isMySubmission) {
      this.setData({ titleKey: 'submit.editMySubmissionTitle', 'txt.hint': t('submit.myHint') });
    }
    this.decorateRelations(this.data.relations);
    this.refreshRelationTypeOptions();
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  // 关系卡文案/头像按当前语言重建（type 存枚举 key）
  decorateRelations(relations) {
    const list = (relations || []).map((rel) => ({
      ...rel,
      typeLabel: relationUtil.relationLabel(rel.type),
      coverUrl: rel.coverUrl || PLACEHOLDER,
      campusLabel: rel.campus ? campusLabel(rel.campus) : '',
    }));
    this.setData({ relations: list });
  },

  buildRelCampusTabs() {
    const formCampus = CAMPUSES[this.data.form.campusIndex];
    return [
      { key: 'form', label: campusLabel(formCampus) },
      { key: 'all', label: t('form.relationCampusAll') },
    ];
  },

  refreshRelationTypeOptions() {
    const catId = this.data.relSelectedCatId;
    if (!catId) {
      this.setData({ relTypeOptions: [] });
      return;
    }
    const sex = this.relationTargetSex();
    this.setData({ relTypeOptions: relationUtil.typeOptions(sex, this.data.relSelectedType) });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onPicker(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: Number(e.detail.value) });
    if (field === 'campusIndex') this.setData({ relCampusTabs: this.buildRelCampusTabs() });
  },

  // 两级品种选择器：column 0 换大类时刷新第二列
  onBreedColumnChange(e) {
    const column = Number(e.detail.column);
    const value = Number(e.detail.value);
    const next = this.data.breedPickerValue.slice();
    next[column] = value;
    if (column === 0) next[1] = 0;
    this.setData({ breedRange: breedUtil.pickerRange(next[0]), breedPickerValue: next });
  },

  onBreedChange(e) {
    const picked = e.detail.value || [];
    const groupIndex = Number(picked[0]) || 0;
    const keyIndex = Number(picked[1]) || 0;
    const key = breedUtil.keyFromPicker(groupIndex, keyIndex);
    this.setData({
      'form.breed': key,
      'form.breedGroupIndex': groupIndex,
      'form.breedKeyIndex': keyIndex,
      breedPickerValue: [groupIndex, keyIndex],
      breedLabelText: breedUtil.breedLabel(key) || t('breed.unknown'),
    });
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
        this.refreshPhotoSlot();
      },
    });
  },

  onRemovePhoto() {
    this.setData({ photoTempFile: null, photoPreview: '', replacePhotoId: '' });
    this.refreshPhotoSlot();
  },

  // 我的提交编辑：点已有照片 → 选择新图替换（保持同一 photoId / 同一条审核）
  onReplaceExistingPhoto(e) {
    if (this.data.busy) return;
    const photoId = e.currentTarget.dataset.id;
    if (!photoId) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file) return;
        this.setData({
          photoTempFile: file,
          photoPreview: file.tempFilePath,
          replacePhotoId: photoId,
        });
        this.refreshPhotoSlot();
      },
    });
  },

  onRemoveExistingPhoto(e) {
    if (this.data.busy) return;
    const photoId = e.currentTarget.dataset.id;
    const existingPhotos = (this.data.existingPhotos || []).filter((photo) => photo.photoId !== photoId);
    const patch = { existingPhotos };
    if (this.data.replacePhotoId === photoId) {
      patch.replacePhotoId = '';
      patch.photoPreview = '';
      patch.photoTempFile = null;
    }
    this.setData(patch);
    this.refreshPhotoSlot();
  },

  // 新建猫照片的拍摄月份（只到月，默认本月）
  onTakenMonthChange(e) {
    const month = String((e.detail && e.detail.value) || '').slice(0, 7);
    if (!photoMonth.isValidMonth(month)) return;
    this.setData({
      photoTakenMonth: month,
      photoTakenMonthLabel: photoMonth.monthLabel(month),
    });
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

  // 开关：失踪与返回喵星互斥（勾一个自动取消另一个并提示，F29）
  onToggle(e) {
    const field = e.currentTarget.dataset.field;
    const value = !this.data.form[field];
    const patch = { [`form.${field}`]: value };
    if (value && field === 'isMissing' && this.data.form.isInCatStar) {
      patch['form.isInCatStar'] = false;
      wx.showToast({ title: t('form.missingAndStarHint'), icon: 'none' });
    } else if (value && field === 'isInCatStar' && this.data.form.isMissing) {
      patch['form.isMissing'] = false;
      wx.showToast({ title: t('form.missingAndStarHint'), icon: 'none' });
    }
    this.setData(patch);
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

  // ---------- 关系编辑区（F27/F28） ----------
  findRelation(catId) {
    return (this.data.relations || []).filter((rel) => rel.catId === catId)[0] || null;
  },

  onOpenRelationSheet() {
    if ((this.data.relations || []).length >= relationUtil.MAX_RELATIONS) {
      wx.showToast({ title: t('err.cat.relationTooMany'), icon: 'none' });
      return;
    }
    this.setData({
      relSheetVisible: true,
      relSelectedCatId: '',
      relSelectedName: '',
      relSelectedType: '',
      relTypeOptions: [],
      relEditingExisting: false,
    });
    this.loadRelationOptions();
  },

  onEditRelation(e) {
    const catId = e.currentTarget.dataset.catId;
    const rel = this.findRelation(catId);
    if (!rel) return;
    // 编辑已有关系：校区切到「全部」，保证跨校区目标也在列表里
    this.setData({
      relSheetVisible: true,
      relCampus: 'all',
      relSelectedCatId: rel.catId,
      relSelectedName: rel.name,
      relSelectedType: rel.type,
      relEditingExisting: true,
    });
    this.loadRelationOptions(rel.catId);
  },

  closeRelationSheet() {
    this.setData({ relSheetVisible: false });
  },

  onRelCampusTap(e) {
    const campus = e.currentTarget.dataset.key;
    if (campus === this.data.relCampus) return;
    this.setData({
      relCampus: campus,
      relSelectedCatId: '',
      relSelectedName: '',
      relSelectedType: '',
      relTypeOptions: [],
      relEditingExisting: false,
    });
    this.loadRelationOptions();
  },

  // 拉可选猫咪（已通过、未删除；跨校区可选）
  async loadRelationOptions(keepCatId) {
    this.setData({ relOptionsLoading: true });
    const campus = this.data.relCampus === 'all' ? 'all' : CAMPUSES[this.data.form.campusIndex];
    try {
      const { cats } = await callApi('listCatOptions', { campus });
      const excluded = {};
      (this.data.relations || []).forEach((rel) => {
        excluded[rel.catId] = true;
      });
      const list = (cats || []).filter((cat) => {
        if (!cat || !cat._id) return false;
        if (this.editId && cat._id === this.editId) return false; // 不能选自己
        if (excluded[cat._id] && cat._id !== keepCatId) return false; // 已有关系不重复
        return true;
      });
      const coverFileIds = list.map((cat) => cat.coverFileId).filter(Boolean);
      const urlMap = coverFileIds.length ? await resolveTempUrls(coverFileIds) : {};
      const options = list.map((cat) => ({
        _id: cat._id,
        name: cat.name,
        sex: cat.sex,
        campus: cat.campus,
        campusLabel: cat.campus ? campusLabel(cat.campus) : '',
        coverUrl: (cat.coverFileId && urlMap[cat.coverFileId]) || PLACEHOLDER,
      }));
      this.setData({ relOptions: options, relOptionsLoading: false });
      // 编辑已有关系时保持选中态（目标可能已被排除逻辑保留）
      if (keepCatId) {
        const hit = options.filter((opt) => opt._id === keepCatId)[0];
        if (hit) {
          this.setData({ relSelectedName: hit.name });
          this.refreshRelationTypeOptions();
        }
      }
    } catch (e) {
      this.setData({ relOptions: [], relOptionsLoading: false });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  onPickRelationTarget(e) {
    const catId = e.currentTarget.dataset.catId;
    const option = (this.data.relOptions || []).filter((opt) => opt._id === catId)[0];
    if (!option) return;
    const existing = this.findRelation(catId);
    // 已有关系默认沿用原类型；新关系按对方性别给默认类型
    const type = existing ? existing.type : relationUtil.defaultTypeForSex(option.sex);
    this.setData({
      relSelectedCatId: catId,
      relSelectedName: option.name,
      relSelectedType: type,
      relEditingExisting: !!existing,
      relTypeOptions: relationUtil.typeOptions(option.sex, type),
    });
  },

  onPickRelationType(e) {
    const type = e.currentTarget.dataset.type;
    if (!type) return;
    this.setData({
      relSelectedType: type,
      relTypeOptions: relationUtil.typeOptions(
        this.relationTargetSex(),
        type
      ),
    });
  },

  relationTargetSex() {
    const catId = this.data.relSelectedCatId;
    const option = (this.data.relOptions || []).filter((opt) => opt._id === catId)[0];
    if (option) return option.sex;
    const rel = this.findRelation(catId);
    return rel ? rel.sex : null;
  },

  onSaveRelation() {
    const catId = this.data.relSelectedCatId;
    if (!catId) {
      wx.showToast({ title: t('form.relationTarget'), icon: 'none' });
      return;
    }
    const type = this.data.relSelectedType;
    if (!type) {
      wx.showToast({ title: t('form.relationType'), icon: 'none' });
      return;
    }
    const option = (this.data.relOptions || []).filter((opt) => opt._id === catId)[0] || {};
    const existing = this.findRelation(catId);
    const entry = {
      catId,
      type,
      name: option.name || (existing && existing.name) || '',
      campus: option.campus || (existing && existing.campus) || '',
      sex: option.sex !== undefined ? option.sex : existing && existing.sex,
      coverFileId: (existing && existing.coverFileId) || null,
      coverUrl: option.coverUrl || (existing && existing.coverUrl) || PLACEHOLDER,
    };
    const list = (this.data.relations || []).filter((rel) => rel.catId !== catId).concat([entry]);
    this.decorateRelations(list);
    this.setData({ relSheetVisible: false });
  },

  onRemoveRelation(e) {
    const catId = e.currentTarget.dataset.catId;
    if (!catId) return;
    const list = (this.data.relations || []).filter((rel) => rel.catId !== catId);
    this.decorateRelations(list);
  },

  onDeleteSelectedRelation() {
    const catId = this.data.relSelectedCatId;
    if (!catId) return;
    this.onRemoveRelation({ currentTarget: { dataset: { catId } } });
    this.setData({ relSheetVisible: false });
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
      // 品种：新建/编辑都可填（未知提交 null，服务端落 null）
      breed: form.breed || null,
    };
    // 性别：新建时所有人可填；编辑时只有管理员能改。普通用户编辑不发送 sex，
    // 服务端同样会剔除，避免「改了没生效」的假象
    if (!this.editId || this.data.isAdmin || this.data.isMySubmission) {
      payload.sex = SEX_VALUES[form.sexIndex];
    }
    // 状态位：提交新猫时所有人都能填；编辑时只有管理员能改（服务端同样兜底）
    if (!this.editId || this.data.isAdmin || this.data.isMySubmission) {
      payload.isNeutered = form.isNeutered;
      payload.isAdopted = form.isAdopted;
      payload.isInCatStar = form.isInCatStar;
      payload.isMissing = form.isMissing;
    }
    // 关系：新建时所有人可填；已通过档案的编辑仅管理员（PRD §3.2）
    if (!this.editId || this.data.isAdmin || this.data.isMySubmission) {
      payload.relations = (this.data.relations || []).map((rel) => ({
        catId: rel.catId,
        type: rel.type,
      }));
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
            payload.photoTakenMonth = this.data.photoTakenMonth;
          }
        } catch (e) {
          this.setData({ busy: false });
          wx.hideLoading();
          wx.showToast({ title: this.data.txt.photoFailed, icon: 'none' });
          return;
        }
      }

      if (this.data.isMySubmission) {
        const photoParams = photoEdit.photoSubmitParams({
          existingPhotos: this.data.existingPhotos,
          photoPreview: this.data.photoPreview,
          replacePhotoId: this.data.replacePhotoId,
        });
        let photoFileId;
        let photoSize;
        if (photoParams.hasNewPhoto) {
          try {
            const uploaded = await this.uploadSubmitPhoto();
            if (uploaded) {
              photoFileId = uploaded.fileId;
              photoSize = uploaded.size;
            }
          } catch (err) {
            this.setData({ busy: false });
            wx.hideLoading();
            wx.showToast({ title: this.data.txt.photoFailed, icon: 'none' });
            return;
          }
        }
        await callApi('updateMySubmission', {
          catId: this.editId,
          fields: payload,
          relations: payload.relations,
          keepPhotoIds: photoParams.keepPhotoIds,
          replacePhotoId: photoParams.replacePhotoId,
          photoFileId,
          photoSize,
          photoTakenMonth: this.data.photoTakenMonth,
        });
        this.setData({ busy: false });
        wx.hideLoading();
        wx.showToast({ title: t('my.resubmitSuccess'), icon: 'success' });
        setTimeout(() => wx.navigateBack(), 800);
        return;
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
