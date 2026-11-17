'use strict';

// 我的提交编辑（待审/被驳回新猫）的照片槽位规则（owner 2026-11-17）。
// 一条待审提交最多保留一张照片：
// - 有原照片：点照片更换（替换，保持同 photoId / 同一条审核）或右上角 × 删除；
// - 原照片删光后：重新出现「选择照片」入口，可以再选一张；
// - 不能在原照片之外追加上传第二张（服务端 err.photo.replaceOnly 兜底）。
const MAX_PENDING_PHOTOS = 1;

// 照片区展示状态：原图格子 / 添加入口 / 新图预览 / 拍摄月份行 的显隐
function photoEditState(input) {
  const isMySubmission = !!(input && input.isMySubmission);
  const existingPhotos = ((input && input.existingPhotos) || []).filter(
    (photo) => photo && photo.photoId
  );
  const preview = !!(input && input.photoPreview);
  const count = existingPhotos.length;
  return {
    // 有原照片且当前没在换图时，把原照片格子显示出来
    showExisting: isMySubmission && count > 0 && !preview,
    // 槽位为空（原照片都删了 / 本来就没有）且没有待提交新图时，显示添加入口
    canAdd: !preview && (!isMySubmission || count < MAX_PENDING_PHOTOS),
    showPreview: preview,
    // 拍摄月份：有原照片且没换图时不显示（原照片自带月份），其余情况显示
    showMonth: !isMySubmission || preview || count === 0,
  };
}

// 提交参数：保留哪些原照片、是否替换某张、是否带新图
function photoSubmitParams(input) {
  const existingPhotos = ((input && input.existingPhotos) || []).filter(
    (photo) => photo && photo.photoId
  );
  const photoPreview = !!(input && input.photoPreview);
  const replacePhotoId = (input && input.replacePhotoId) || '';
  return {
    keepPhotoIds: existingPhotos.map((photo) => photo.photoId),
    // 只有「新图 + 明确替换目标」才带 replacePhotoId；删光后重选按新增处理
    replacePhotoId: photoPreview && replacePhotoId ? replacePhotoId : undefined,
    hasNewPhoto: photoPreview,
  };
}

module.exports = { MAX_PENDING_PHOTOS, photoEditState, photoSubmitParams };
