// 列表 / 详情共用的封面解析与临时 URL 批量解析

const PLACEHOLDER = '/images/cat-placeholder.png';

function approvedPhotos(cat) {
  return ((cat && cat.photos) || []).filter((p) => p && p.status === 'approved');
}

// 封面 fileId：coverPhotoId（approved）→ 最早 approved → null
function resolveCoverFileId(cat) {
  const approved = approvedPhotos(cat);
  if (!approved.length) return null;
  if (cat.coverPhotoId) {
    const hit = approved.filter((p) => p.photoId === cat.coverPhotoId)[0];
    if (hit) return hit.fileId;
  }
  const earliest = approved.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  return earliest ? earliest.fileId : null;
}

// 批量换临时 URL；失败的 fileID 不写进结果，调用方回退占位图
async function resolveTempUrls(fileIds) {
  const uniq = [];
  (fileIds || []).forEach((id) => {
    if (id && uniq.indexOf(id) < 0) uniq.push(id);
  });
  if (!uniq.length) return {};
  const map = {};
  try {
    const res = await wx.cloud.getTempFileURL({ fileList: uniq });
    (res.fileList || []).forEach((item) => {
      if (item.status === 0 && item.tempFileURL) map[item.fileID] = item.tempFileURL;
    });
  } catch (e) {
    console.error('[cats] getTempFileURL 失败', e);
  }
  return map;
}

module.exports = { PLACEHOLDER, resolveCoverFileId, resolveTempUrls, approvedPhotos };
