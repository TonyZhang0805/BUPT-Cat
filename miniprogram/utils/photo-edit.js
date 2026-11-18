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

// 删除照片后的槽位状态（owner 2026-11-18 修复）：
// - 传 removePhotoId：点原照片右上角 ×，删掉这张原照片；
// - 不传 removePhotoId：点预览区的「移除」，丢弃当前新图。如果这张新图本来是点原照片
//   换出来的（replacePhotoId 指向原图），原图也必须一起删掉——否则会「删掉新图后
//   旧图又露出来」，用户看到的是「移除无效」。
// 返回的字段可直接 setData；slotEmpty 表示槽位回到「从未选照片」的初始状态。
function photoRemovePatch(input) {
  const existingPhotos = ((input && input.existingPhotos) || []).filter(
    (photo) => photo && photo.photoId
  );
  const hasPreview = !!(input && input.photoPreview);
  const replacePhotoId = (input && input.replacePhotoId) || '';
  const removePhotoId = (input && input.removePhotoId) || '';
  let nextPhotos = existingPhotos;
  let dropPreview = false;

  if (removePhotoId) {
    nextPhotos = existingPhotos.filter((photo) => photo.photoId !== removePhotoId);
    // 删的正是「正在换图」的原照片：新图预览也一起作废
    dropPreview = hasPreview && replacePhotoId === removePhotoId;
  } else if (hasPreview) {
    dropPreview = true;
    // 预览的新图是在替换原照片：原照片一并删掉（本次修复的核心）
    if (replacePhotoId) {
      nextPhotos = existingPhotos.filter((photo) => photo.photoId !== replacePhotoId);
    }
  }

  const photoPreview = dropPreview ? '' : (input && input.photoPreview) || '';
  return {
    existingPhotos: nextPhotos,
    photoPreview,
    photoTempFile: dropPreview ? null : (input && input.photoTempFile) || null,
    replacePhotoId: dropPreview ? '' : (input && input.replacePhotoId) || '',
    // 删掉的原照片张数（用来判断是否需要把拍摄月份重置回本月）
    droppedExisting: nextPhotos.length < existingPhotos.length,
    // 是否丢弃了正在预览的新图（页面据此清掉后台上传任务与状态）
    droppedPreview: dropPreview,
    slotEmpty: nextPhotos.length === 0 && !photoPreview,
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

module.exports = { MAX_PENDING_PHOTOS, photoEditState, photoRemovePatch, photoSubmitParams };
