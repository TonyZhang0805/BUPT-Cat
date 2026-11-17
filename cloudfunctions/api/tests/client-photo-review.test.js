'use strict';

// 批量照片审核多选逻辑：勾选/全选/已选 id 必须与页面展示一致。
const test = require('node:test');
const assert = require('node:assert');
const {
  syncSelection,
  togglePhoto,
  setAllSelected,
  selectedPhotoIds,
} = require('../../../miniprogram/utils/photo-review');

const PHOTOS = [
  { photoId: 'p1', selected: false },
  { photoId: 'p2', selected: false },
  { photoId: 'p3', selected: false },
];

test('syncSelection：计数与全选状态', () => {
  assert.deepEqual(syncSelection(PHOTOS), { selectedCount: 0, allSelected: false });
  const one = togglePhoto(PHOTOS, 1);
  assert.deepEqual(syncSelection(one), { selectedCount: 1, allSelected: false });
  const all = setAllSelected(PHOTOS, true);
  assert.deepEqual(syncSelection(all), { selectedCount: 3, allSelected: true });
  assert.deepEqual(syncSelection([]), { selectedCount: 0, allSelected: false });
});

test('togglePhoto：只切换目标项，不改原数组（setData 用新数组）', () => {
  const next = togglePhoto(PHOTOS, 0);
  assert.equal(next[0].selected, true);
  assert.equal(next[1].selected, false);
  assert.equal(PHOTOS[0].selected, false, '不修改入参，避免和 this.data 引用混淆');
  assert.deepEqual(selectedPhotoIds(next), ['p1']);
});

test('togglePhoto：越界索引不崩、不改变选择', () => {
  assert.deepEqual(selectedPhotoIds(togglePhoto(PHOTOS, -1)), []);
  assert.deepEqual(selectedPhotoIds(togglePhoto(PHOTOS, 99)), []);
  assert.deepEqual(selectedPhotoIds(togglePhoto(null, 0)), []);
});

test('setAllSelected / selectedPhotoIds：全选与清空', () => {
  const all = setAllSelected(PHOTOS, true);
  assert.deepEqual(selectedPhotoIds(all), ['p1', 'p2', 'p3']);
  const none = setAllSelected(all, false);
  assert.deepEqual(selectedPhotoIds(none), []);
  assert.deepEqual(syncSelection(none).allSelected, false);
});

test('上传者删除权限：已通过照片不可删，待审/已驳回可删', () => {
  const {
    isDeletable,
    deletablePhotoIds,
  } = require('../../../miniprogram/utils/photo-review');
  const photos = [
    { photoId: 'p1', status: 'approved' },
    { photoId: 'p2', status: 'pending' },
    { photoId: 'p3', status: 'rejected' },
  ];
  assert.equal(isDeletable(photos[0]), false);
  assert.equal(isDeletable(photos[1]), true);
  assert.equal(isDeletable(photos[2]), true);
  assert.equal(isDeletable(null), false);
  assert.deepEqual(deletablePhotoIds(photos), ['p2', 'p3']);
  assert.deepEqual(deletablePhotoIds(null), []);
});
