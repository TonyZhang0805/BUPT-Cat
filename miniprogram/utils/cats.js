// 列表 / 详情共用的封面解析与临时 URL 批量解析

const PLACEHOLDER = '/images/cat-placeholder.png';

function approvedPhotos(cat) {
  return ((cat && cat.photos) || []).filter((p) => p && p.status === 'approved');
}

// 封面照片对象：coverPhotoId（approved）→ 最早 approved → null
function resolveCoverPhoto(cat) {
  const approved = approvedPhotos(cat);
  if (!approved.length) return null;
  if (cat.coverPhotoId) {
    const hit = approved.filter((p) => p.photoId === cat.coverPhotoId)[0];
    if (hit) return hit;
  }
  const earliest = approved.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  return earliest || null;
}

// 封面 fileId：便于直接给 image 的 src 用
function resolveCoverFileId(cat) {
  const cover = resolveCoverPhoto(cat);
  return cover ? cover.fileId : null;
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

// 系统生成的默认昵称也要翻译（设计 §3.8）
function displayNickname(nickname) {
  if (!nickname) return null;
  const m = /^铲屎官_(\d+)$/.exec(nickname);
  if (!m) return nickname;
  const { t } = require('./i18n');
  return t('nickname.default', { n: m[1] });
}

module.exports = {
  PLACEHOLDER,
  resolveCoverPhoto,
  resolveCoverFileId,
  resolveTempUrls,
  approvedPhotos,
  displayNickname,
};
