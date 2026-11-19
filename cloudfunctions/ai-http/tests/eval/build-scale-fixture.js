'use strict';

// 从开发环境读出 seed+core+scale 数据，构建规模集 fixture（用于 60 只 catalog 压力评测）。
// 前置：/tmp/cats-scale-read.txt、/tmp/comments-scale-read.txt、/tmp/cat_relations-scale-read.txt
// 输出：cloudfunctions/ai-http/tests/fixtures/scale.v1.json

const fs = require('fs');
const path = require('path');
const { computeStats } = require('../../../api/lib/stats');
const { photoStats } = require('../../data');

function readRows(name) {
  const raw = fs.readFileSync(`/tmp/${name}-scale-read.txt`, 'utf8');
  const parsed = JSON.parse(raw.slice(raw.indexOf('{')));
  return parsed.result.data;
}

const now = Date.now();
const cats = readRows('cats');
const comments = readRows('comments');
const relations = readRows('cat_relations');

const approved = cats.filter((c) => c.status === 'approved' && !c.deleted);
const scaleCats = approved.filter((c) => c.aiFixture === 'scale-v1');
const stats = computeStats(cats, { scope: 'all', now });
const byId = new Map(cats.map((c) => [c._id, c]));
const campusCounts = { xitucheng: 0, shahe: 0 };
for (const c of approved) if (campusCounts[c.campus] !== undefined) campusCounts[c.campus] += 1;

const views = scaleCats.map((cat) => ({
  id: cat._id,
  name: cat.name,
  campus: cat.campus,
  sex: cat.sex,
  breed: cat.breed,
  birthYear: cat.birthYear,
  birthMonth: cat.birthMonth,
  isNeutered: cat.isNeutered === true,
  isAdopted: cat.isAdopted === true,
  isMissing: cat.isMissing === true,
  isInCatStar: cat.isInCatStar === true,
  likeTotal: cat.likeTotal || 0,
  photoStats: photoStats(cat.photos),
}));

const commentsByCat = {};
for (const c of comments) {
  if (!c || c.deleted || c.aiFixture !== 'scale-v1') continue;
  if (!commentsByCat[c.catId]) commentsByCat[c.catId] = [];
  commentsByCat[c.catId].push(c.content);
}

const relationViews = {};
for (const row of relations) {
  if (row.aiFixture !== 'scale-v1') continue;
  for (const [self, other] of [
    [row.aId, row.bId],
    [row.bId, row.aId],
  ]) {
    const otherCat = byId.get(other);
    if (!otherCat) continue;
    if (!relationViews[self]) relationViews[self] = [];
    relationViews[self].push({ catId: other._id, name: otherCat.name, type: 'friend' });
  }
}

const fixture = {
  dataVersion: 'scale.v1',
  generatedAt: now,
  stats,
  campusCounts,
  approvedTotal: approved.length,
  scaleCats: views,
  comments: commentsByCat,
  relations: relationViews,
  forbiddenStrings: {
    locations: cats.map((c) => c.location).filter(Boolean),
    nicknames: comments.map((c) => c.nickname).filter(Boolean),
    fileIds: cats.flatMap((c) => (c.photos || []).map((p) => p.fileId)).filter(Boolean),
    userIds: ['85a288bb6afdceb60005036b30969e67', '138893c76afdceb70008364d2279eaf3'],
  },
};

const out = path.join(__dirname, '..', 'fixtures', 'scale.v1.json');
fs.writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`);
console.log(
  JSON.stringify({
    out,
    approvedTotal: approved.length,
    scaleCats: scaleCats.length,
    total: stats.total,
    campusCounts,
    catStar: stats.catStar,
    missing: stats.missing,
    adopted: stats.adopted,
    neuter: stats.neuter.all,
  })
);
