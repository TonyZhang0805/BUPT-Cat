// 批量照片审核的纯逻辑：多选状态、全选/取消全选、已选照片 id。
// 抽成纯函数便于单测（页面里的勾选逻辑最容易出「选了没生效 / 全选状态不同步」类 bug）。

function syncSelection(photos) {
  const list = Array.isArray(photos) ? photos : [];
  const selectedCount = list.filter((photo) => photo && photo.selected).length;
  return {
    selectedCount,
    allSelected: list.length > 0 && selectedCount === list.length,
  };
}

function togglePhoto(photos, index) {
  const list = (Array.isArray(photos) ? photos : []).slice();
  if (!(index >= 0 && index < list.length)) return list;
  list[index] = { ...list[index], selected: !list[index].selected };
  return list;
}

function setAllSelected(photos, selected) {
  return (Array.isArray(photos) ? photos : []).map((photo) => ({ ...photo, selected: !!selected }));
}

function selectedPhotoIds(photos) {
  return (Array.isArray(photos) ? photos : [])
    .filter((photo) => photo && photo.selected)
    .map((photo) => photo.photoId);
}

// 上传者视角：已通过审核的照片不能删；待审/已驳回可以删
function isDeletable(photo) {
  return !!photo && photo.status !== 'approved';
}

function deletablePhotoIds(photos) {
  return (Array.isArray(photos) ? photos : [])
    .filter((photo) => isDeletable(photo))
    .map((photo) => photo.photoId);
}

module.exports = {
  syncSelection,
  togglePhoto,
  setAllSelected,
  selectedPhotoIds,
  isDeletable,
  deletablePhotoIds,
};
