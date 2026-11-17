'use strict';

// AI 取数接口（PRD §3.8 / §5.5）：只读、脱敏快照。
// 输出：统计 + 已通过猫的公开档案 + 关系摘要（type/名字）。
// 明确不输出：location、照片（含 URL / fileId）、uploader、openid、token、评论、待审编辑、驳回理由等。

const { computeStats, fetchApprovedCats } = require('./stats');
const { relationSummariesForCats } = require('./relations');

// 快照字段白名单（新增字段必须显式加到这里，避免误带敏感字段）
const AI_CAT_FIELDS = [
  'id',
  'name',
  'campus',
  'sex',
  'breed',
  'birthYear',
  'birthMonth',
  'isNeutered',
  'isAdopted',
  'isMissing',
  'isInCatStar',
  'likeTotal',
  'relations',
];

function nullish(value) {
  return value === undefined ? null : value;
}

// 单只猫 → 快照条目（_id 改名 id，不暴露内部字段）
function toAiCat(cat, relations) {
  return {
    id: cat._id,
    name: cat.name || '',
    campus: cat.campus,
    sex: nullish(cat.sex),
    breed: nullish(cat.breed),
    birthYear: nullish(cat.birthYear),
    birthMonth: nullish(cat.birthMonth),
    isNeutered: cat.isNeutered === true,
    isAdopted: cat.isAdopted === true,
    isMissing: cat.isMissing === true,
    isInCatStar: cat.isInCatStar === true,
    likeTotal: typeof cat.likeTotal === 'number' ? cat.likeTotal : 0,
    relations: (relations || []).map((row) => ({ type: row.type, name: row.name })),
  };
}

async function buildAiSnapshot(db, options) {
  const opts = options || {};
  const now = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
  const cats = await fetchApprovedCats(db, 'all');
  const stats = computeStats(cats, { scope: 'all', now });
  const relationMap = await relationSummariesForCats(db, cats);
  return {
    generatedAt: now,
    stats,
    cats: cats.map((cat) => toAiCat(cat, relationMap.get(cat._id))),
  };
}

module.exports = { AI_CAT_FIELDS, buildAiSnapshot, toAiCat };
