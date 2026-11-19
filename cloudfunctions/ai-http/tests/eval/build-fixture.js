'use strict';

// 从开发环境读出的实际数据构建核心集 fixture（只保留公开可评测字段）。
// 运行：node cloudfunctions/ai-http/tests/eval/build-fixture.js
// 输入：/tmp/cats-read.txt、/tmp/comments-read.txt、/tmp/cat_relations-read.txt
// 输出：cloudfunctions/ai-http/tests/fixtures/core.v1.json

const fs = require('fs');
const path = require('path');
const { computeStats } = require('../../../api/lib/stats');
const { photoStats } = require('../../data');

function readRows(name) {
  const raw = fs.readFileSync(`/tmp/${name}-read.txt`, 'utf8');
  const parsed = JSON.parse(raw.slice(raw.indexOf('{')));
  return parsed.result.data;
}

const now = Date.now();
const cats = readRows('cats');
const comments = readRows('comments');
const relations = readRows('cat_relations');

const approved = cats.filter((c) => c.status === 'approved' && !c.deleted);
const stats = computeStats(cats, { scope: 'all', now });

const byId = new Map(cats.map((c) => [c._id, c]));
const catViews = approved.map((cat) => ({
  id: cat._id,
  name: cat.name,
  campus: cat.campus,
  sex: cat.sex === undefined ? null : cat.sex,
  breed: cat.breed === undefined ? null : cat.breed,
  birthYear: cat.birthYear,
  birthMonth: cat.birthMonth,
  isNeutered: cat.isNeutered === true,
  isAdopted: cat.isAdopted === true,
  isMissing: cat.isMissing === true,
  isInCatStar: cat.isInCatStar === true,
  personalityTags: cat.personalityTags || [],
  intro: cat.intro || '',
  likeTotal: cat.likeTotal || 0,
  favoriteTotal: cat.favoriteTotal || 0,
  createdAt: cat.createdAt,
  photos: photoStats(cat.photos),
}));

const commentsByCat = {};
for (const c of comments) {
  if (!c || c.deleted) continue;
  if (!commentsByCat[c.catId]) commentsByCat[c.catId] = [];
  commentsByCat[c.catId].push({ content: c.content, createdAt: c.createdAt });
}

const relationViews = {};
for (const row of relations) {
  for (const [self, other] of [
    [row.aId, row.bId],
    [row.bId, row.aId],
  ]) {
    const otherCat = byId.get(other);
    if (!otherCat) continue;
    if (!relationViews[self]) relationViews[self] = [];
    // 显示类型：存储 type 描述 b 相对 a；对 self=a 用 type，self=b 用 inverseType
    const type = self === row.aId ? row.type : row.inverseType;
    relationViews[self].push({
      catId: otherCat._id,
      name: otherCat.name,
      campus: otherCat.campus,
      sex: otherCat.sex === undefined ? null : otherCat.sex,
      breed: otherCat.breed === undefined ? null : otherCat.breed,
      type,
    });
  }
}

const negatives = cats
  .filter((c) => c.status !== 'approved' || c.deleted)
  .map((c) => ({ id: c._id, name: c.name, status: c.status, deleted: !!c.deleted }));

const fixture = {
  dataVersion: 'core.v1',
  generatedAt: now,
  stats,
  cats: catViews,
  relations: relationViews,
  comments: commentsByCat,
  negatives,
  personal: {
    A: {
      userId: '85a288bb6afdceb60005036b30969e67',
      favorites: ['seed-cat-1', 'seed-cat-9'],
      likes: { 'seed-cat-1': 3 },
    },
    B: {
      userId: '138893c76afdceb70008364d2279eaf3',
      favorites: ['seed-cat-2'],
      likes: { 'seed-cat-1': 2 },
    },
  },
  // 隐私扫描用的真实值（fixture 里的假 location / 昵称 / fileId）
  forbiddenStrings: {
    locations: cats.map((c) => c.location).filter(Boolean),
    nicknames: comments.map((c) => c.nickname).filter(Boolean),
    fileIds: cats.flatMap((c) => (c.photos || []).map((p) => p.fileId)).filter(Boolean),
    userIds: ['85a288bb6afdceb60005036b30969e67', '138893c76afdceb70008364d2279eaf3'],
  },
};

const out = path.join(__dirname, '..', 'fixtures', 'core.v1.json');
fs.writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`);
console.log(
  JSON.stringify({
    out,
    catsApproved: approved.length,
    stats: {
      total: stats.total,
      existing: stats.existing,
      adopted: stats.adopted,
      missing: stats.missing,
      catStar: stats.catStar,
      neuterAll: stats.neuter.all,
      neuterExisting: stats.neuter.existing,
      gender: stats.gender,
      month: stats.month,
      breeds: stats.breeds,
    },
    commentsCats: Object.keys(commentsByCat).length,
    relationsCats: Object.keys(relationViews).length,
  })
);
