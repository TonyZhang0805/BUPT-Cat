const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { preparePhoto, galleryPhotoOptions } = require('../../utils/image');
const { uploadCloudFile } = require('../../utils/upload');
const { mapWithConcurrency } = require('../../utils/async');
const photoMonth = require('../../utils/photo-month');
const { newBatchId } = require('../../utils/batch-id');

const MAX_PICK_COUNT = 9;
// 并发上传：9 张照片串行要等 9 次压缩+上传+接口；并发 3 路约快 2~3 倍
const UPLOAD_CONCURRENCY = 3;

function buildText() {
  return {
    title: t('photoUpload.title'),
    takenMonth: t('photo.takenMonth'),
    hint: t('photoUpload.hint'),
    pick: t('photoUpload.pick'),
    addMore: t('photoUpload.addMore'),
    upload: t('photoUpload.upload'),
    replace: t('photoUpload.replace'),
    selected: t('photoUpload.selected'),
    empty: t('photoUpload.empty'),
    remove: t('common.delete'),
    uploadSuccess: t('photo.uploadSuccess'),
    uploadPending: t('photo.uploadPending'),
    uploadPartial: t('photo.uploadPartial'),
    compressing: t('photo.compressing'),
    uploading: t('photo.uploading'),
    uploadFailed: t('photo.failed'),
    monthInvalid: t('err.photo.monthInvalid'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
  };
}

Page({
  data: {
    catId: '',
    catName: '',
    uploadForText: '',
    titleKey: 'photoUpload.title',
    replacePhotoId: '',
    replaceMode: false,
    txt: {},
    photos: [],
    uploading: false,
    takenMonth: '',
    takenMonthLabel: '',
    currentMonth: '',
    countLabel: '',
  },

  onLoad(query) {
    const replacePhotoId = (query && query.replacePhotoId) || '';
    const queryMonth = (query && query.takenMonth) || '';
    const month = photoMonth.isValidMonth(queryMonth) ? queryMonth : photoMonth.currentMonth();
    let catName = (query && query.name) || '';
    try {
      catName = decodeURIComponent(catName);
    } catch (e) {
      /* 非法转义时保留原值 */
    }
    this.setData({
      catId: (query && (query.catId || query.id)) || '',
      catName,
      uploadForText: catName ? t('photoUpload.uploadFor', { name: catName }) : '',
      titleKey: replacePhotoId ? 'photoUpload.replaceTitle' : 'photoUpload.title',
      replacePhotoId,
      replaceMode: !!replacePhotoId,
      txt: buildText(),
      takenMonth: month,
      takenMonthLabel: photoMonth.monthLabel(month),
      currentMonth: month,
      countLabel: t('photoUpload.selected', { n: 0, max: MAX_PICK_COUNT }),
    });
    if (!getToken()) {
      wx.showToast({ title: t('err.UNAUTHORIZED'), icon: 'none' });
      setTimeout(() => wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/login/index' }) }), 600);
      return;
    }
    if (!this.data.catId) {
      wx.showToast({ title: t('err.cat.notFound'), icon: 'none' });
      setTimeout(() => wx.navigateBack(), 600);
    }
  },

  refreshLang() {
    this.setData({
      txt: buildText(),
      uploadForText: this.data.catName ? t('photoUpload.uploadFor', { name: this.data.catName }) : '',
      takenMonthLabel: photoMonth.monthLabel(this.data.takenMonth || photoMonth.currentMonth()),
      countLabel: t('photoUpload.selected', { n: (this.data.photos || []).length, max: MAX_PICK_COUNT }),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  onTakenMonthChange(e) {
    const month = String((e.detail && e.detail.value) || '').slice(0, 7);
    if (!photoMonth.isValidMonth(month)) return;
    this.setData({
      takenMonth: month,
      takenMonthLabel: photoMonth.monthLabel(month),
    });
  },

  // 一次最多 9 张；可分多次选择，已选照片可删除
  onPick() {
    if (this.data.uploading) return;
    const remain = this.data.replaceMode
      ? 1
      : MAX_PICK_COUNT - (this.data.photos || []).length;
    if (remain <= 0) {
      wx.showToast({ title: this.data.txt.hint, icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const picked = (res.tempFiles || []).filter(Boolean).slice(0, remain);
        if (!picked.length) return;
        const newPhotos = picked.map((file) => ({ tempFilePath: file.tempFilePath, size: file.size || 0 }));
        const photos = this.data.replaceMode ? newPhotos.slice(0, 1) : (this.data.photos || []).concat(newPhotos);
        this.setData({
          photos,
          countLabel: t('photoUpload.selected', { n: photos.length, max: MAX_PICK_COUNT }),
        });
      },
    });
  },

  onRemove(e) {
    if (this.data.uploading) return;
    const index = Number(e.currentTarget.dataset.index);
    const photos = (this.data.photos || []).slice();
    if (!(index >= 0 && index < photos.length)) return;
    photos.splice(index, 1);
    this.setData({
      photos,
      countLabel: t('photoUpload.selected', { n: photos.length, max: MAX_PICK_COUNT }),
    });
  },

  onPreview(e) {
    const index = Number(e.currentTarget.dataset.index);
    const urls = (this.data.photos || []).map((photo) => photo.tempFilePath).filter(Boolean);
    if (!urls.length) return;
    wx.previewImage({ urls, current: urls[index] || urls[0] });
  },

  // 逐张「压缩 → 上传 → 登记」；成功后 toast 并返回详情页
  async onUpload() {
    if (this.data.uploading) return;
    if (!getToken()) {
      wx.showToast({ title: t('err.UNAUTHORIZED'), icon: 'none' });
      return;
    }
    const photos = this.data.photos || [];
    if (!photos.length) {
      wx.showToast({ title: this.data.txt.empty, icon: 'none' });
      return;
    }
    const takenMonth = this.data.takenMonth || photoMonth.currentMonth();
    if (!photoMonth.isValidMonth(takenMonth)) {
      wx.showToast({ title: this.data.txt.monthInvalid, icon: 'none' });
      return;
    }

    this.setData({ uploading: true });
    const total = photos.length;

    // 更换自己的待审照片：同一 photoId 原地替换，管理员审核条目不会新增
    if (this.data.replaceMode) {
      wx.showLoading({ title: this.data.txt.compressing, mask: true });
      try {
        const prepared = await preparePhoto(photos[0], galleryPhotoOptions());
        wx.showLoading({ title: this.data.txt.uploading, mask: true });
        const up = await uploadCloudFile(
          prepared.tempFilePath,
          `cats/${this.data.catId}/${Date.now()}_replace.jpg`
        );
        await callApi('replaceMyPendingPhoto', {
          catId: this.data.catId,
          photoId: this.data.replacePhotoId,
          fileId: up.fileID,
          size: prepared.size,
          takenMonth,
        });
        wx.hideLoading();
        this.setData({ uploading: false });
        wx.showToast({ title: t('my.resubmitSuccess'), icon: 'success' });
        setTimeout(() => {
          wx.navigateBack({
            fail: () => wx.redirectTo({ url: `/pages/detail/index?id=${this.data.catId}` }),
          });
        }, 900);
      } catch (err) {
        wx.hideLoading();
        this.setData({ uploading: false });
        wx.showToast({ title: t(keyForError(err)), icon: 'none' });
      }
      return;
    }

    // 并发上传（3 路）：每张「压缩 → 上传 → 登记」，失败的保留在页面可重试。
    // 同一次提交共用一个 batchId，管理员在审核中心能把这几张合成一条批量审核。
    // 部分失败后用户点「重试」时沿用同一个 batchId：否则重传的几张会被当成另一次提交，
    // 审核中心里一次提交裂成两条。
    if (!this.batchId) this.batchId = newBatchId();
    const batchId = this.batchId;
    const failedFlags = new Array(total).fill(false);
    let ok = 0;
    let pendingCount = 0;
    let doneCount = 0;
    let firstError = null;
    const showProgress = () => {
      const n = Math.min(doneCount + 1, total);
      wx.showLoading({ title: `${n}/${total}`, mask: true });
    };
    showProgress();
    await mapWithConcurrency(photos, UPLOAD_CONCURRENCY, async (photo, i) => {
      try {
        const prepared = await preparePhoto(photo, galleryPhotoOptions());
        const up = await uploadCloudFile(
          prepared.tempFilePath,
          `cats/${this.data.catId}/${Date.now()}_${i}.jpg`
        );
        const res = await callApi('uploadPhoto', {
          catId: this.data.catId,
          fileId: up.fileID,
          size: prepared.size,
          takenMonth,
          batchId,
        });
        if (res && res.status === 'pending') pendingCount += 1;
        ok += 1;
      } catch (err) {
        failedFlags[i] = true;
        if (!firstError) {
          firstError = err && err.code === 'PHOTO_TOO_LARGE' ? { msgKey: 'photo.tooLarge' } : err;
        }
        console.warn('[photo-upload] 第 ' + (i + 1) + ' 张上传失败', err);
      } finally {
        doneCount += 1;
        showProgress();
      }
    });
    const failed = photos.filter((photo, i) => failedFlags[i]);
    wx.hideLoading();
    this.setData({ uploading: false });

    if (ok > 0 && failed.length === 0) {
      const title = pendingCount > 0 ? t('photo.uploadPending', { n: pendingCount }) : this.data.txt.uploadSuccess;
      wx.showToast({ title, icon: pendingCount > 0 ? 'none' : 'success' });
      setTimeout(() => {
        wx.navigateBack({
          fail: () => wx.reLaunch({ url: `/pages/detail/index?id=${this.data.catId}` }),
        });
      }, 900);
      return;
    }

    // 部分/全部失败：成功的已入库，失败的保留在页面上可重试
    this.setData({
      photos: failed,
      countLabel: t('photoUpload.selected', { n: failed.length, max: MAX_PICK_COUNT }),
    });
    if (ok === 0 && firstError && firstError.msgKey) {
      wx.showToast({ title: t(keyForError(firstError)), icon: 'none' });
    } else if (ok === 0) {
      wx.showToast({ title: this.data.txt.uploadFailed, icon: 'none' });
    } else {
      wx.showToast({ title: t('photo.uploadPartial', { ok, fail: failed.length }), icon: 'none' });
    }
  },
});
