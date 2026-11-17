'use strict';

// 列表 / 封面的纯逻辑，便于单测

function approvedPhotos(photos) {
  if (!Array.isArray(photos)) return [];
  return photos.filter((p) => p && p.status === 'approved');
}

// 封面解析：coverPhotoId（且 approved）→ 最早 approved → null（页面用占位图）
function resolveCover(photos, coverPhotoId) {
  const approved = approvedPhotos(photos);
  if (coverPhotoId && approved.some((p) => p.photoId === coverPhotoId)) return coverPhotoId;
  if (!approved.length) return null;
  const earliest = approved.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  return earliest.photoId;
}

// 封面 fileId（关系小卡 / listCatOptions 用）：与 resolveCover 同口径，取不到返回 null
function coverFileId(photos, coverPhotoId) {
  const photoId = resolveCover(photos, coverPhotoId);
  if (!photoId) return null;
  const photo = approvedPhotos(photos).filter((p) => p.photoId === photoId)[0];
  return (photo && photo.fileId) || null;
}

// 写库侧的封面回退：当前封面已失效时，回退到数组里第一张 approved 照片（没有就 null）。
// 审核 / 删除照片后写回时用它，避免把 coverPhotoId 留成指向已不存在照片的悬空值。
function nextCover(photos, coverPhotoId) {
  const list = Array.isArray(photos) ? photos : [];
  const coverOk =
    coverPhotoId && list.some((p) => p && p.photoId === coverPhotoId && p.status === 'approved');
  if (coverOk) return coverPhotoId;
  const first = list.filter((p) => p && p.status === 'approved')[0];
  return first ? first.photoId : null;
}

// tab → 查询条件
function tabFilter(tab) {
  // 纪念墙单独一个 tab；校区 tab 包含该校区所有猫（含已回喵星的）
  if (tab === 'memorial') return { isInCatStar: true };
  if (tab === 'shahe') return { campus: 'shahe' };
  return { campus: 'xitucheng' };
}

// 排序参数归一化：只认 'newest'，其余（含未传/非法值）一律按点赞数。
// listCats / listFavorites 都先过这里，保证两处对非法 sort 的回退行为一致。
function normalizeSort(value) {
  return value === 'newest' ? 'newest' : 'likes';
}

function sortCats(cats, sort) {
  const list = (cats || []).slice();
  if (sort === 'likes') {
    list.sort((a, b) => (b.likeTotal || 0) - (a.likeTotal || 0) || (b.createdAt || 0) - (a.createdAt || 0));
  } else {
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  return list;
}

module.exports = { resolveCover, coverFileId, nextCover, tabFilter, normalizeSort, sortCats, approvedPhotos };
