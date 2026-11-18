'use strict';

// 客户端「我的提交」照片槽位纯函数（owner 2026-11-17 二次修复）：
// 有原图只能更换/删除；删光后重新出现添加入口；不能追加第二张。
const test = require('node:test');
const assert = require('node:assert');

const { MAX_PENDING_PHOTOS, photoEditState, photoRemovePatch, photoSubmitParams } = require('../../../miniprogram/utils/photo-edit');

const P1 = { photoId: 'p1', url: 'url-1' };
const P2 = { photoId: 'p2', url: 'url-2' };

test('photoEditState：原照片存在时显示原图，不显示添加入口/月份行', () => {
  const state = photoEditState({ isMySubmission: true, existingPhotos: [P1], photoPreview: '' });
  assert.equal(state.showExisting, true);
  assert.equal(state.canAdd, false);
  assert.equal(state.showPreview, false);
  assert.equal(state.showMonth, false);
});

test('photoEditState：先删光原照片后必须重新出现添加入口（owner 报告的问题）', () => {
  const state = photoEditState({ isMySubmission: true, existingPhotos: [], photoPreview: '' });
  assert.equal(state.showExisting, false);
  assert.equal(state.canAdd, true, '删掉唯一照片后应能再选一张');
  assert.equal(state.showMonth, true, '重新选图时要能改拍摄月份');
});

test('photoEditState：换图中只显示新图预览与月份行，避免原图和新图同时占位', () => {
  const state = photoEditState({ isMySubmission: true, existingPhotos: [P1], photoPreview: 'tmp-new' });
  assert.equal(state.showExisting, false);
  assert.equal(state.canAdd, false);
  assert.equal(state.showPreview, true);
  assert.equal(state.showMonth, true);
});

test('photoEditState：新建猫照片区（非我的提交）保持原行为', () => {
  const empty = photoEditState({ isMySubmission: false, existingPhotos: [], photoPreview: '' });
  assert.equal(empty.canAdd, true);
  assert.equal(empty.showMonth, true);
  const picked = photoEditState({ isMySubmission: false, existingPhotos: [], photoPreview: 'tmp' });
  assert.equal(picked.canAdd, false);
  assert.equal(picked.showPreview, true);
  assert.equal(picked.showMonth, true);
});

test('photoEditState：历史数据 2 张照片时不显示添加入口（槽位上限 1）', () => {
  assert.equal(MAX_PENDING_PHOTOS, 1);
  const state = photoEditState({
    isMySubmission: true,
    existingPhotos: [P1, { photoId: 'p2', url: 'url-2' }],
    photoPreview: '',
  });
  assert.equal(state.canAdd, false);
  assert.equal(state.showExisting, true);
});

test('photoSubmitParams：删光后重选按新增提交（不带 replacePhotoId）', () => {
  const params = photoSubmitParams({
    existingPhotos: [],
    photoPreview: 'tmp-new',
    replacePhotoId: '',
  });
  assert.deepEqual(params, { keepPhotoIds: [], replacePhotoId: undefined, hasNewPhoto: true });
});

test('photoSubmitParams：点原照片更换时带 replacePhotoId 并保留同一条记录', () => {
  const params = photoSubmitParams({
    existingPhotos: [P1],
    photoPreview: 'tmp-new',
    replacePhotoId: 'p1',
  });
  assert.deepEqual(params, { keepPhotoIds: ['p1'], replacePhotoId: 'p1', hasNewPhoto: true });
});

test('photoSubmitParams：只保留原照片时不带新图；删除后不带 replacePhotoId', () => {
  assert.deepEqual(
    photoSubmitParams({ existingPhotos: [P1], photoPreview: '', replacePhotoId: 'p1' }),
    { keepPhotoIds: ['p1'], replacePhotoId: undefined, hasNewPhoto: false }
  );
  assert.deepEqual(
    photoSubmitParams({ existingPhotos: [], photoPreview: '', replacePhotoId: '' }),
    { keepPhotoIds: [], replacePhotoId: undefined, hasNewPhoto: false }
  );
});

// ---------- 删除照片的状态转移（owner 2026-11-18 修复） ----------
// 复现：有原照片 p1 → 点 p1 换新图（replacePhotoId=p1，photoPreview=tmp）
//       → 点「移除」→ 修复前只清预览，p1 又显示出来；修复后 p1 也要删掉，槽位清空。

test('photoRemovePatch：换图预览点移除 → 新图和被替换的原图一起删，回到初始添加入口', () => {
  const patch = photoRemovePatch({
    existingPhotos: [P1],
    photoPreview: 'tmp-new',
    photoTempFile: { tempFilePath: 'tmp-new' },
    replacePhotoId: 'p1',
  });
  assert.deepEqual(patch.existingPhotos, [], '被替换的原图必须一起删，否则移除后旧图又露出来');
  assert.equal(patch.photoPreview, '');
  assert.equal(patch.photoTempFile, null);
  assert.equal(patch.replacePhotoId, '');
  assert.equal(patch.droppedExisting, true);
  assert.equal(patch.droppedPreview, true);
  assert.equal(patch.slotEmpty, true);

  // 页面用同一份数据重算展示态：应出现「+ 选择照片」入口
  const state = photoEditState({
    isMySubmission: true,
    existingPhotos: patch.existingPhotos,
    photoPreview: patch.photoPreview,
  });
  assert.equal(state.showExisting, false);
  assert.equal(state.canAdd, true);
  assert.equal(state.showPreview, false);
  assert.equal(state.showMonth, true);
});

test('photoRemovePatch：没有原图时移除新图预览 → 空槽，不误报删了原图', () => {
  const patch = photoRemovePatch({
    existingPhotos: [],
    photoPreview: 'tmp-new',
    photoTempFile: { tempFilePath: 'tmp-new' },
    replacePhotoId: '',
  });
  assert.deepEqual(patch.existingPhotos, []);
  assert.equal(patch.photoPreview, '');
  assert.equal(patch.droppedExisting, false, '本来就没有原图，不应该触发月份重置');
  assert.equal(patch.droppedPreview, true);
  assert.equal(patch.slotEmpty, true);
});

test('photoRemovePatch：点原照片右上角 × → 只删这张，不影响其它原图/预览', () => {
  const patch = photoRemovePatch({ existingPhotos: [P1, P2], photoPreview: '' });
  assert.deepEqual(patch.existingPhotos, [P1, P2], '没有 removePhotoId 时不能删原图');
  const removed = photoRemovePatch({
    existingPhotos: [P1, P2],
    photoPreview: '',
    removePhotoId: 'p1',
  });
  assert.deepEqual(removed.existingPhotos, [P2]);
  assert.equal(removed.photoPreview, '');
  assert.equal(removed.droppedExisting, true);
  assert.equal(removed.droppedPreview, false);
  assert.equal(removed.slotEmpty, false);
});

test('photoRemovePatch：删的正是正在换图的原照片 → 新图预览一起作废', () => {
  const patch = photoRemovePatch({
    existingPhotos: [P1],
    photoPreview: 'tmp-new',
    photoTempFile: { tempFilePath: 'tmp-new' },
    replacePhotoId: 'p1',
    removePhotoId: 'p1',
  });
  assert.deepEqual(patch.existingPhotos, []);
  assert.equal(patch.photoPreview, '');
  assert.equal(patch.photoTempFile, null);
  assert.equal(patch.replacePhotoId, '');
  assert.equal(patch.slotEmpty, true);
});

test('photoRemovePatch：纯函数，不修改入参数组/对象', () => {
  const existingPhotos = [P1];
  photoRemovePatch({ existingPhotos, photoPreview: 'tmp', replacePhotoId: 'p1' });
  assert.deepEqual(existingPhotos, [P1]);
});
