// 照片墙批量删除的选择逻辑：勾选/取消、全选/取消全选、已选状态。
// 抽成纯函数便于单测（多选状态不同步是这类交互最容易出的 bug）。

function isSelected(selectedIds, photoId) {
  return (selectedIds || []).indexOf(photoId) >= 0;
}

// 点一张照片：已选则取消，未选则加入
function toggleSelection(selectedIds, photoId) {
  const list = Array.isArray(selectedIds) ? selectedIds.slice() : [];
  if (typeof photoId !== 'string' || !photoId) return list;
  const index = list.indexOf(photoId);
  if (index >= 0) list.splice(index, 1);
  else list.push(photoId);
  return list;
}

// 全选/取消全选：selected=true 把 ids 并入已选；false 只移除这些 ids（不影响其它月份已选的）
function setAllSelection(selectedIds, photoIds, selected) {
  const current = Array.isArray(selectedIds) ? selectedIds.slice() : [];
  const ids = (Array.isArray(photoIds) ? photoIds : []).filter((id) => typeof id === 'string' && id);
  if (selected) {
    ids.forEach((id) => {
      if (current.indexOf(id) < 0) current.push(id);
    });
    return current;
  }
  return current.filter((id) => ids.indexOf(id) < 0);
}

// 当前展示的照片是否已全选（没有照片时为 false，按钮显示「全选」）
function allSelected(photoIds, selectedIds) {
  const ids = (Array.isArray(photoIds) ? photoIds : []).filter((id) => typeof id === 'string' && id);
  if (!ids.length) return false;
  const selected = selectedIds || [];
  return ids.every((id) => selected.indexOf(id) >= 0);
}

module.exports = { isSelected, toggleSelection, setAllSelection, allSelected };
