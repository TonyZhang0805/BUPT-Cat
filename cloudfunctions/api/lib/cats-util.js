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

// tab → 查询条件
function tabFilter(tab) {
  if (tab === 'memorial') return { isInCatStar: true };
  if (tab === 'shahe') return { campus: 'shahe', isInCatStar: false };
  return { campus: 'xitucheng', isInCatStar: false };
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

module.exports = { resolveCover, tabFilter, sortCats, approvedPhotos };
