const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { tagOptions, MAX_TAGS } = require('../../utils/tags');
const { preparePhoto, submitPhotoOptions } = require('../../utils/image');
const { resolveTempUrls, PLACEHOLDER } = require('../../utils/cats');
const { uploadCloudFile } = require('../../utils/upload');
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
    retry: t('common.retry'),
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
    // 选图后立即后台上传：提交时通常已经传好，减少等待（owner 2026-11-17 提速）
    photoUploadStatus: '',
    photoUploadStatusText: '',
    replacePhotoId: '',
    // 我的提交编辑：单张照片槽位的显隐（删光原照片后重新出现添加入口）
    photoSlot: { showExisting: false, canAdd: true, showPreview: false, showMonth: true },
    // 我的提交编辑：加载状态/错误/服务端 canEdit。加载完成前禁止选图与提交，
    // 否则用户先选的图会被加载结果覆盖成「原图 + 新图」的非法组合（owner 2026-11-18 修复）
    mySubmissionLoading: false,
    mySubmissionLoadError: '',
    canEditSubmission: true,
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
    // 本次是否有提交请求发出 / 是否处于「发出过但结果不确定」状态：
    // 结果不确定时绝不能删候选云文件（可能已落库被引用），见 owner 2026-11-18 复查修复
    this.submitAttempted = false;
    this.photoUncertain = false;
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
      // 编辑模式统一加载门禁（我的提交 / 管理员编辑已通过档案）：
      // 加载完成前不渲染表单，避免空表单提交覆盖档案字段/清空关系（复查修复）
      this.setData({ mySubmissionLoading: true, mySubmissionLoadError: '' });
      if (this.fromMy) this.loadMySubmissionForEdit();
      else this.loadForEdit();
    }
  },

  async loadForEdit() {
    const seq = (this.editLoadSeq || 0) + 1;
    this.editLoadSeq = seq;
    try {
      // 已通过档案的编辑仅管理员可用（v2.12 起普通用户不再有待审编辑）
      const res = await callApi('getCat', { id: this.editId });
      if (seq !== this.editLoadSeq) return;
      const cat = res.cat;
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
        mySubmissionLoading: false,
        mySubmissionLoadError: '',
      });
      // 编辑档案的校区可能在表单加载后才回填：关系弹层的校区 tab 要跟着重算
      this.setData({ relCampusTabs: this.buildRelCampusTabs() });
      this.decorateRelations(relations);
      this.formSnapshot = this.makeFormSnapshot();
      const nav = this.selectComponent('#nav');
      if (nav && nav.refreshLang) nav.refreshLang();
    } catch (e) {
      if (seq !== this.editLoadSeq) return;
      const msg = t(keyForError(e));
      this.setData({ mySubmissionLoading: false, mySubmissionLoadError: msg });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  // 从「我的提交」进入：读自己的待审/被驳回新猫，允许修改全部字段、关系与照片。
  async loadMySubmissionForEdit() {
    const seq = (this.mySubmissionLoadSeq || 0) + 1;
    this.mySubmissionLoadSeq = seq;
    try {
      const res = await callApi('getMySubmission', { catId: this.editId });
      if (seq !== this.mySubmissionLoadSeq) return;
      // 照片并发版本（服务端审计 F2）：重新提交时带回；别处改过照片时服务端会拒绝
      this.photosVersion =
        res && typeof res.photosVersion === 'number' ? res.photosVersion : null;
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
      // 下拉刷新/重新加载以服务端快照为准：丢弃未提交的换图预览与 replacePhotoId。
      // 否则刷新后仍是「原图 + 新图预览」但 replacePhotoId 已被清空，提交必报 replaceOnly。
      this.invalidatePhotoUpload(!this.photoUncertain);
      this.photoUncertain = false;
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
        photoPreview: '',
        photoTempFile: null,
        replacePhotoId: '',
        photoUploadStatus: '',
        photoUploadStatusText: '',
        mySubmissionLoading: false,
        mySubmissionLoadError: '',
        canEditSubmission: !!(res && res.canEdit),
        photoTakenMonth: month,
        photoTakenMonthLabel: photoMonth.monthLabel(month),
        tagOptions: tagOptions(cat.personalityTags || []),
      });
      this.setData({ relCampusTabs: this.buildRelCampusTabs() });
      this.refreshPhotoSlot();
      this.initialRelationSig = this.relationSignature(relations);
      this.decorateRelations(relations);
      this.formSnapshot = this.makeFormSnapshot();
      const nav = this.selectComponent('#nav');
      if (nav && nav.refreshLang) nav.refreshLang();
    } catch (e) {
      if (seq !== this.mySubmissionLoadSeq) return;
      const msg = t(keyForError(e));
      this.setData({ mySubmissionLoading: false, mySubmissionLoadError: msg });
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  // 加载失败后的重试入口（下拉刷新也可重试）；兼容我的提交与管理員编辑档案
  retryLoadMySubmission() {
    if (this.data.mySubmissionLoading) return;
    this.setData({ mySubmissionLoading: true, mySubmissionLoadError: '' });
    if (this.data.isMySubmission) this.loadMySubmissionForEdit();
    else if (this.editId) this.loadForEdit();
  },

  // 提交冲突（err.photo.stale）后只刷新照片快照与版本，不丢用户正在编辑的表单字段。
  // 候选文件不删：结果可能已落库（响应丢失后重试会拿到 stale），删了会造成破图。
  async refreshPhotosSnapshot() {
    try {
      const res = await callApi('getMySubmission', { catId: this.editId });
      this.photosVersion =
        res && typeof res.photosVersion === 'number' ? res.photosVersion : null;
      const photos = (((res || {}).cat || {}).photos || []).filter((photo) => photo && photo.fileId);
      const urlMap = photos.length ? await resolveTempUrls(photos.map((photo) => photo.fileId)) : {};
      const existingPhotos = photos.map((photo) => ({
        photoId: photo.photoId,
        url: urlMap[photo.fileId] || '',
        takenMonth: photo.takenMonth || '',
        monthLabel: photoMonth.isValidMonth(photo.takenMonth)
          ? photoMonth.monthLabel(photo.takenMonth)
          : '',
      }));
      this.invalidatePhotoUpload(false);
      this.setData({
        existingPhotos,
        photoPreview: '',
        photoTempFile: null,
        replacePhotoId: '',
        photoUploadStatus: '',
        photoUploadStatusText: '',
        mySubmissionLoadError: '',
      });
      this.refreshPhotoSlot();
      return true;
    } catch (e) {
      return false;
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
    // 三种标题：编辑我的提交 / 管理员编辑档案 / 新建；切语言时要保持当前模式
    let titleKey = 'submit.title';
    if (this.data.isMySubmission) titleKey = 'submit.editMySubmissionTitle';
    else if (this.editId) titleKey = 'submit.editTitle';
    this.setData({
      titleKey,
      txt: buildText(this.data.isAdmin),
      campusLabels: CAMPUSES.map(campusLabel),
      sexLabels: [t('cat.sex.unknown'), t('cat.sex.male'), t('cat.sex.female')],
      yearLabels: YEARS.map((year) => (year === null ? t('form.birthUnknown') : String(year))),
      monthLabels: MONTHS.map((month) => (month === null ? t('form.birthUnknown') : String(month))),
      tagOptions: tagOptions(form.tags),
      breedRange: breedUtil.pickerRange(form.breedGroupIndex),
      breedLabelText: breedUtil.breedLabel(form.breed) || t('breed.unknown'),
      photoTakenMonthLabel: photoMonth.monthLabel(this.data.photoTakenMonth || photoMonth.currentMonth()),
      photoUploadStatusText: this.photoStatusText(this.data.photoUploadStatus),
      relCampusTabs: this.buildRelCampusTabs(),
    });
    if (this.data.isMySubmission) {
      this.setData({ titleKey: 'submit.editMySubmissionTitle', 'txt.hint': t('submit.myHint') });
      // 原照片的月份文案是加载时按当时语言算的，切语言后要跟着重算（owner 2026-11-18）
      const existingPhotos = (this.data.existingPhotos || []).map((photo) => ({
        ...photo,
        monthLabel: photoMonth.isValidMonth(photo.takenMonth)
          ? photoMonth.monthLabel(photo.takenMonth)
          : '',
      }));
      this.setData({ existingPhotos });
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

  // 选填照片：选完立刻后台压缩+上传（提交时通常已传好，明显减少等待）
  onChooseSubmitPhoto() {
    if (this.data.busy || this.data.mySubmissionLoading) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file) return;
        this.setData({ photoTempFile: file, photoPreview: file.tempFilePath });
        this.refreshPhotoSlot();
        this.startPhotoUpload(file);
      },
    });
  },

  // 移除照片：换图预览中点「移除」= 新图和它替换的原图一起删（owner 2026-11-18 修复）。
  // 之前只清掉新图预览，被替换的原图又露出来，看起来像「移除没生效」。
  onRemovePhoto() {
    if (this.data.busy || this.data.mySubmissionLoading) return;
    this.applyPhotoRemoval(photoEdit.photoRemovePatch(this.photoRemoveInput()));
  },

  onRemoveExistingPhoto(e) {
    if (this.data.busy || this.data.mySubmissionLoading) return;
    const photoId = e.currentTarget.dataset.id;
    if (!photoId) return;
    this.applyPhotoRemoval(
      photoEdit.photoRemovePatch({ ...this.photoRemoveInput(), removePhotoId: photoId })
    );
  },

  // 照片删除入口共用的当前槽位数据（原图 / 新图预览 / 正在替换的 photoId）
  photoRemoveInput() {
    return {
      existingPhotos: this.data.existingPhotos,
      photoPreview: this.data.photoPreview,
      photoTempFile: this.data.photoTempFile,
      replacePhotoId: this.data.replacePhotoId,
    };
  },

  applyPhotoRemoval(patch) {
    const next = {
      existingPhotos: patch.existingPhotos,
      photoPreview: patch.photoPreview,
      photoTempFile: patch.photoTempFile,
      replacePhotoId: patch.replacePhotoId,
    };
    // 删掉的原照片如果带着拍摄月份，槽位清空后要回到本月：
    // 否则下一张新图会默默继承旧照片的月份（owner 2026-11-18 顺带修复）。
    if (patch.droppedExisting && patch.slotEmpty) {
      const month = photoMonth.currentMonth();
      next.photoTakenMonth = month;
      next.photoTakenMonthLabel = photoMonth.monthLabel(month);
    }
    if (patch.droppedPreview) this.invalidatePhotoUpload();
    this.setData(next);
    if (patch.droppedPreview) this.setPhotoUploadStatus('');
    this.refreshPhotoSlot();
  },

  // 我的提交编辑：点已有照片 → 选择新图替换（保持同一 photoId / 同一条审核）
  onReplaceExistingPhoto(e) {
    if (this.data.busy || this.data.mySubmissionLoading) return;
    const photoId = e.currentTarget.dataset.id;
    if (!photoId) return;
    const targetPhoto = (this.data.existingPhotos || []).filter((photo) => photo.photoId === photoId)[0];
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file) return;
        const patch = {
          photoTempFile: file,
          photoPreview: file.tempFilePath,
          replacePhotoId: photoId,
        };
        // 历史多照片：换哪张就用哪张的拍摄月份，别继承列表第一张的（复查修复）
        if (targetPhoto && photoMonth.isValidMonth(targetPhoto.takenMonth)) {
          patch.photoTakenMonth = targetPhoto.takenMonth;
          patch.photoTakenMonthLabel = photoMonth.monthLabel(targetPhoto.takenMonth);
        }
        this.setData(patch);
        this.refreshPhotoSlot();
        this.startPhotoUpload(file);
      },
    });
  },

  // 关系快照：我的提交重新提交时，只有关系真的改了才带 relations（省一次服务端关系读写）
  relationSignature(relations) {
    return (relations || [])
      .map((rel) => `${rel.catId}:${rel.type}`)
      .sort()
      .join('|');
  },

  // ---------- 照片：选图即后台压缩+上传，提交时直接复用 ----------
  invalidatePhotoUpload(deleteFiles) {
    this.photoUploadToken = (this.photoUploadToken || 0) + 1;
    this.photoUploadTask = null;
    if (this.photoUploadResult) {
      const fileId = this.photoUploadResult.fileId;
      this.photoUploadResult = null;
      // 用户删掉/换掉照片：已传好的文件顺手删掉，避免云存储残留。
      // photoUncertain=true 表示上一次提交结果不明（可能已落库），此时不删。
      if (deleteFiles !== false && !this.photoSubmitted && !this.photoUncertain) {
        wx.cloud.deleteFile({ fileList: [fileId] }).catch(() => {});
      }
    }
  },

  photoStatusText(status) {
    const map = {
      compressing: t('photo.compressing'),
      uploading: t('photo.uploading'),
      done: t('photo.ready'),
      failed: t('photo.uploadRetry'),
    };
    return status ? map[status] || '' : '';
  },

  setPhotoUploadStatus(status) {
    this.setData({ photoUploadStatus: status, photoUploadStatusText: this.photoStatusText(status) });
  },

  startPhotoUpload(file) {
    if (!file) return null;
    this.invalidatePhotoUpload();
    const token = (this.photoUploadToken || 0) + 1;
    this.photoUploadToken = token;
    this.setPhotoUploadStatus('compressing');
    const task = (async () => {
      const prepared = await preparePhoto(file, submitPhotoOptions());
      if (token !== this.photoUploadToken) return null;
      this.setPhotoUploadStatus('uploading');
      const up = await uploadCloudFile(prepared.tempFilePath, `cats/pending/${Date.now()}.jpg`);
      if (token !== this.photoUploadToken) {
        wx.cloud.deleteFile({ fileList: [up.fileID] }).catch(() => {});
        return null;
      }
      const result = { fileId: up.fileID, size: prepared.size };
      this.photoUploadResult = result;
      this.setPhotoUploadStatus('done');
      return result;
    })();
    task.catch(() => {
      if (token === this.photoUploadToken) {
        this.photoUploadResult = null;
        this.setPhotoUploadStatus('failed');
      }
    });
    this.photoUploadTask = task;
    return task;
  },

  // 提交时确保照片已上传：后台任务已完成直接复用；失败/未开始则现场重试一次
  async ensurePhotoUploaded() {
    if (!this.data.photoTempFile) return null;
    if (this.photoUploadResult) return this.photoUploadResult;
    if (this.photoUploadTask) {
      try {
        const done = await this.photoUploadTask;
        if (done) return done;
      } catch (e) {
        /* 后台那一次失败：下面重新上传 */
      }
    }
    this.setData({ photoUploadStatus: '' });
    return this.startPhotoUpload(this.data.photoTempFile);
  },

  // 页面退出时清理还没被提交引用到的已上传照片（避免云存储孤儿文件）
  onUnload() {
    // 未提交且不在提交中的已上传文件要清掉（v2.2 §8）；提交中/已提交时不能删，
    // 否则可能删掉服务端正在引用的文件（owner 2026-11-18 修复）
    this.invalidatePhotoUpload(!this.photoSubmitted && !this.data.busy);
  },

  // 提交阶段提示：压缩/上传/提交分开显示，用户知道卡在哪一步
  showStage(key) {
    try {
      wx.showLoading({ title: t(key), mask: true });
    } catch (e) {
      /* 旧基础库不支持重复 showLoading 时忽略 */
    }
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

  // 点一下选中（深色），再点一下取消（浅色）；最多 MAX_TAGS 个，超限只提示不写入
  onToggleTag(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    const tags = this.data.form.tags.slice();
    const idx = tags.indexOf(key);
    if (idx >= 0) {
      tags.splice(idx, 1);
    } else {
      if (tags.length >= MAX_TAGS) {
        wx.showToast({ title: t('err.cat.tagsTooMany'), icon: 'none' });
        return;
      }
      tags.push(key);
    }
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
    // 请求序号：快速切校区时旧请求后到不能覆盖新校区的列表（复查修复）
    const seq = (this.relOptionsSeq || 0) + 1;
    this.relOptionsSeq = seq;
    this.setData({ relOptionsLoading: true });
    const campus = this.data.relCampus === 'all' ? 'all' : CAMPUSES[this.data.form.campusIndex];
    try {
      const { cats } = await callApi('listCatOptions', { campus });
      if (seq !== this.relOptionsSeq) return;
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
      if (seq !== this.relOptionsSeq) return;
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
    if (this.data.isEdit) {
      if (this.data.mySubmissionLoading) {
        wx.showToast({ title: t('common.loading'), icon: 'none' });
        return;
      }
      if (this.data.mySubmissionLoadError) {
        wx.showToast({ title: this.data.mySubmissionLoadError, icon: 'none' });
        return;
      }
      if (this.data.isMySubmission && !this.data.canEditSubmission) {
        wx.showToast({ title: t('err.cat.notPendingEdit'), icon: 'none' });
        return;
      }
    }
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
    // 从这一刻起结果可能不确定（网络超时/响应丢失）：退出/换图时不能自动删候选文件
    this.submitAttempted = true;
    this.photoUncertain = false;
    wx.showLoading({ title: t('common.loading'), mask: true });
    try {
      // 照片在选图时已开始后台上传：这里通常只需等剩余部分
      const uploadPhoto = async () => {
        if (this.photoUploadResult) return this.photoUploadResult;
        this.showStage(this.data.photoUploadStatus === 'uploading' ? 'photo.uploading' : 'photo.processing');
        return this.ensurePhotoUploaded();
      };

      // 新建时把选填照片一起带上去（编辑模式的照片在详情页管理）
      if (!this.editId && this.data.photoTempFile) {
        const uploaded = await uploadPhoto();
        if (uploaded) {
          payload.photoFileId = uploaded.fileId;
          payload.photoSize = uploaded.size;
          payload.photoTakenMonth = this.data.photoTakenMonth;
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
          const uploaded = await uploadPhoto();
          if (uploaded) {
            photoFileId = uploaded.fileId;
            photoSize = uploaded.size;
          }
        }
        const updatePayload = {
          catId: this.editId,
          fields: payload,
          keepPhotoIds: photoParams.keepPhotoIds,
          replacePhotoId: photoParams.replacePhotoId,
          photoFileId,
          photoSize,
          photoTakenMonth: this.data.photoTakenMonth,
        };
        if (typeof this.photosVersion === 'number') {
          updatePayload.photosVersion = this.photosVersion;
        }
        // 关系没改动就不传：服务端可跳过一次关系读取/比对（提速）
        const relationSig = this.relationSignature(this.data.relations);
        if (relationSig !== this.initialRelationSig) {
          updatePayload.relations = payload.relations;
        }
        this.showStage('photo.submitting');
        await callApi('updateMySubmission', updatePayload);
        this.photoSubmitted = true;
        this.setData({ busy: false });
        wx.hideLoading();
        wx.showToast({ title: t('my.resubmitSuccess'), icon: 'success' });
        setTimeout(() => wx.navigateBack(), 600);
        return;
      }

      if (this.editId) {
        this.showStage('photo.submitting');
        await callApi('updateCat', { id: this.editId, fields: payload });
        this.photoSubmitted = true;
        this.setData({ busy: false });
        wx.hideLoading();
        wx.showToast({
          title: this.data.isAdmin ? t('submit.successAdmin') : t('form.submitSuccess'),
          icon: 'success',
        });
        setTimeout(() => wx.navigateBack(), 600);
        return;
      }
      this.showStage('photo.submitting');
      await callApi('submitCat', payload);
      this.photoSubmitted = true;
      this.setData({ busy: false });
      wx.hideLoading();
      wx.showToast({
        title: this.data.isAdmin ? t('submit.successAdmin') : t('form.submitSuccess'),
        icon: 'success',
      });
      setTimeout(() => wx.navigateBack(), 600);
    } catch (e) {
      const msgKey = e && e.msgKey;
      const hasCandidate = !!(this.photoUploadResult && !this.photoSubmitted);
      if (e && e.code === 'VALIDATION') {
        // 服务端明确校验失败说明本次没有落库：删掉刚上传的候选文件，避免云存储孤儿；
        // 预览/本地临时文件保留，重试时会重新上传（服务端审计 F11/F73-12）。
        this.photoUncertain = false;
        if (this.data.isMySubmission && hasCandidate) {
          this.invalidatePhotoUpload();
          this.setPhotoUploadStatus('');
        }
      } else if (hasCandidate) {
        // 网络超时/未知异常/冲突：可能已经落库，绝不能删候选文件（复查修复）
        this.photoUncertain = true;
      }
      this.setData({ busy: false });
      wx.hideLoading();
      // 照片版本冲突：自动刷新版本与照片快照，用户再提交即可，不会一直卡在 stale。
      // 注意不删除候选文件（可能已落库），也不覆盖用户正在编辑的其它字段。
      if (msgKey === 'err.photo.stale' && this.data.isMySubmission) {
        await this.refreshPhotosSnapshot();
      }
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },
  // 下拉刷新前的未保存修改快照：改动过就先确认，避免误触把长表单重填
  makeFormSnapshot() {
    return JSON.stringify({
      form: this.data.form,
      relations: (this.data.relations || [])
        .map((rel) => `${rel.catId}:${rel.type}`)
        .sort(),
      photo: {
        existing: (this.data.existingPhotos || []).map((photo) => photo.photoId).sort(),
        preview: this.data.photoPreview || '',
        replace: this.data.replacePhotoId || '',
      },
    });
  },

  hasUnsavedChanges() {
    if (!this.editId || !this.formSnapshot) return false;
    return this.makeFormSnapshot() !== this.formSnapshot;
  },

  confirmDiscardUnsaved() {
    return new Promise((resolve) => {
      wx.showModal({
        title: t('submit.unsavedRefreshTitle'),
        content: t('submit.unsavedRefreshContent'),
        confirmText: t('common.confirm'),
        cancelText: t('common.cancel'),
        success: (res) => resolve(!!(res && res.confirm)),
        fail: () => resolve(false),
      });
    });
  },

  // 下拉刷新：编辑模式下重新拉一次档案（新建模式无数据可刷，直接收起）
  async onPullDownRefresh() {
    try {
      if (!this.editId) return;
      if (this.hasUnsavedChanges() && !(await this.confirmDiscardUnsaved())) return;
      // 我的提交编辑走 getMySubmission；getCat 对普通用户只返回已通过档案，
      // 这里若用 loadForEdit 会误报 err.cat.notFound 且刷新无效（owner 2026-11-18 修复）
      if (this.data.isMySubmission) await this.loadMySubmissionForEdit();
      else await this.loadForEdit();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
