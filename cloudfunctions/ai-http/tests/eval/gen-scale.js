'use strict';

// 生成规模集（scale.v1）：30 只 approved 合成猫 + 评论 + 关系，全部带 aiFixture 标记。
// 运行：node cloudfunctions/ai-http/tests/eval/gen-scale.js
// 输出：/tmp/scale-cats.json、/tmp/scale-comments.json、/tmp/scale-relations.json

const fs = require('fs');
const { BREED_KEYS } = require('../../../api/lib/breeds');

const now = Date.now();
const DAY = 24 * 3600 * 1000;
const monthStart = (() => {
  const shifted = new Date(now + 8 * 3600 * 1000);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - 8 * 3600 * 1000;
})();
const old = monthStart - 70 * DAY;
const fixture = 'scale-v1';
const A = '85a288bb6afdceb60005036b30969e67';
const B = '138893c76afdceb70008364d2279eaf3';
const CAMPUS = ['xitucheng', 'shahe'];
const SEX = ['male', 'female', null];
const NAMES = [
  '云朵', '奶泡', '布丁', '小鹿', '团团', '圆圆', '芝麻', '花生', '豆沙', '麻薯',
  '年糕', '饺子', '汤包', '小笼', '烧麦', '春卷', '粽子', '月饼', '青团', '糖糕',
  '米糕', '酥饼', '桃酥', '蛋挞', '泡芙', '可颂', '贝果', '司康', '松饼', '华夫',
];

const cats = NAMES.map((name, i) => {
  const campus = CAMPUS[i % 2];
  const sex = SEX[i % 3];
  const neutered = i % 2 === 0;
  const adopted = [2, 7, 12, 19, 24].indexOf(i) >= 0;
  const missing = [4, 11, 21].indexOf(i) >= 0;
  const catStar = [6, 15, 22, 28].indexOf(i) >= 0;
  const photos = [];
  const photoCount = i % 3;
  for (let p = 0; p < photoCount; p += 1) {
    photos.push({
      photoId: `scale-${i + 1}-p${p + 1}`,
      fileId: `cloud://dev-fixture/scale-${i + 1}-${p + 1}.jpg`,
      uploaderId: p % 2 ? A : B,
      uploaderNickname: 'fixture',
      status: 'approved',
      takenMonth: `2026-0${(p % 6) + 1}`,
      createdAt: old + p * DAY,
    });
  }
  return {
    _id: `scale-cat-${String(i + 1).padStart(2, '0')}`,
    name,
    campus,
    sex,
    breed: BREED_KEYS[i % BREED_KEYS.length],
    birthYear: 2015 + (i % 10),
    birthMonth: (i % 12) + 1,
    intro: `${name} 是规模集合成测试猫，用于评测 catalog 规模。`,
    personalityTags: [['friendly', 'shy', 'foodie'][i % 3]],
    photos,
    coverPhotoId: null,
    isNeutered: neutered,
    isAdopted: adopted,
    isInCatStar: catStar,
    isMissing: missing,
    location: `规模集测试位置 ${i + 1}`,
    likeTotal: i % 4,
    favoriteTotal: 0,
    adoptedAt: adopted ? old + DAY : null,
    neuteredAt: neutered ? old + 2 * DAY : null,
    missingAt: missing ? old + 3 * DAY : null,
    catStarAt: catStar ? old + 4 * DAY : null,
    status: 'approved',
    rejectReason: null,
    deleted: false,
    submittedBy: null,
    createdAt: old,
    updatedAt: old,
    aiFixture: fixture,
  };
});

const comments = [];
let seq = 0;
for (let i = 0; i < cats.length; i += 1) {
  const count = i % 5;
  for (let c = 0; c < count; c += 1) {
    seq += 1;
    comments.push({
      _id: `scale-comment-${seq}`,
      catId: cats[i]._id,
      userId: seq % 2 ? A : B,
      nickname: `scale-fixture-${seq}`,
      content: `${cats[i].name} 的第 ${c + 1} 条规模集评论`,
      deleted: false,
      createdAt: old + seq * 1000,
      aiFixture: fixture,
    });
  }
}

function relation(aId, bId) {
  const a = aId < bId ? aId : bId;
  const b = aId < bId ? bId : aId;
  return {
    _id: `${a}_${b}`,
    aId: a,
    bId: b,
    type: 'friend',
    inverseType: 'friend',
    createdAt: old,
    updatedAt: old,
    createdBy: null,
    aiFixture: fixture,
  };
}
const relations = [];
for (let i = 0; i < 10; i += 1) relations.push(relation(cats[i]._id, cats[29 - i]._id));

fs.writeFileSync('/tmp/scale-cats.json', JSON.stringify(cats, null, 2));
fs.writeFileSync('/tmp/scale-comments.json', JSON.stringify(comments, null, 2));
fs.writeFileSync('/tmp/scale-relations.json', JSON.stringify(relations, null, 2));
console.log(
  JSON.stringify({ cats: cats.length, comments: comments.length, relations: relations.length, breeds: new Set(cats.map((c) => c.breed)).size })
);
