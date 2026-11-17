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

// 微信 getTempFileURL 单次文件数上限是 50，超过必须分批，否则整批失败
const TEMP_URL_BATCH_SIZE = 50;

// 批量换临时 URL；失败的 fileID 不写进结果，调用方回退占位图。
// 弱网下整批失败会一次性丢很多图 → 对未解析成功的 fileID 再重试 1 次。
async function resolveTempUrls(fileIds) {
  const uniq = [];
  (fileIds || []).forEach((id) => {
    if (id && uniq.indexOf(id) < 0) uniq.push(id);
  });
  if (!uniq.length) return {};

  const map = {};
  async function fetchBatch(batch) {
    try {
      const res = await wx.cloud.getTempFileURL({ fileList: batch });
      (res.fileList || []).forEach((item) => {
        if (item.status === 0 && item.tempFileURL) map[item.fileID] = item.tempFileURL;
      });
    } catch (e) {
      // 单批失败只丢这一批，其余批次的图仍能正常显示
      console.error('[cats] getTempFileURL 失败', e);
    }
  }

  const batches = [];
  for (let i = 0; i < uniq.length; i += TEMP_URL_BATCH_SIZE) {
    batches.push(uniq.slice(i, i + TEMP_URL_BATCH_SIZE));
  }
  await Promise.all(batches.map(fetchBatch));

  // 只对仍缺 URL 的 fileID 重试一次（上限 50/批）
  const missing = uniq.filter((id) => !map[id]);
  for (let i = 0; i < missing.length; i += TEMP_URL_BATCH_SIZE) {
    await fetchBatch(missing.slice(i, i + TEMP_URL_BATCH_SIZE));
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

// 列表卡片（首页 / 收藏页）共用文案：语言切换时由页面重新生成
function cardLabels() {
  const { t } = require('./i18n');
  return {
    inCatStar: t('cat.inCatStar'),
    neutered: t('cat.neutered'),
    notNeutered: t('cat.notNeutered'),
    adopted: t('cat.adopted'),
    notAdopted: t('cat.notAdopted'),
    missing: t('cat.missing'),
  };
}

// 列表卡片派生字段：切换语言时重跑一遍即可（封面、昵称、出生、品种、标签、点赞、收藏）
function decorateCards(cats, urlMap) {
  const { tagLabel } = require('./tags');
  const { breedLabel } = require('./breeds');
  const { t } = require('./i18n');
  const urls = urlMap || {};
  return (cats || []).map((cat) => {
    const coverFileId = resolveCoverFileId(cat);
    const coverPhoto =
      (cat.photos || []).filter((p) => p && p.fileId === coverFileId)[0] || null;
    return {
      ...cat,
      coverUrl: (coverFileId && urls[coverFileId]) || PLACEHOLDER,
      uploaderNickname: displayNickname(
        coverPhoto && coverPhoto.uploaderNickname ? coverPhoto.uploaderNickname : null
      ),
      birthLabel:
        cat.birthYear && cat.birthMonth ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth }) : '',
      likeTotal: cat.likeTotal || 0,
      myLikeCount: cat.myLikeCount || 0,
      favoriteTotal: cat.favoriteTotal || 0,
      myFavorited: !!cat.myFavorited,
      breedLabel: breedLabel(cat.breed),
      tagLabels: (cat.personalityTags || []).map((key) => tagLabel(key)),
    };
  });
}

module.exports = {
  PLACEHOLDER,
  resolveCoverPhoto,
  resolveCoverFileId,
  resolveTempUrls,
  approvedPhotos,
  displayNickname,
  cardLabels,
  decorateCards,
};
