'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const {
  buildSeedCats,
  buildSeedRelations,
  RELATION_SEEDS,
  CAT_SEEDS,
} = require('../lib/seed-data');
const { BREED_KEYS, isValidBreed } = require('../lib/breeds');
const { RELATION_TYPES, isValidType, validateTypeForSex, pair } = require('../lib/relations');
const { relationsForCat } = require('../lib/relations');
const { computeStats, monthStart } = require('../lib/stats');
const { seed, reset } = require('../handlers/seed');

const SEED_NOW = Date.UTC(2026, 10, 17, 2, 0, 0); // 2026-11-17 10:00 +08
const owner = { _id: 'u-owner', role: 'owner', nickname: '小鱼干', nicknameSet: true };

const cats = buildSeedCats({ owner, now: SEED_NOW });
const relations = buildSeedRelations({ owner, now: SEED_NOW });
const catById = {};
cats.forEach((cat) => {
  catById[cat._id] = cat;
});

test('种子猫：每只 breed 是 null 或注册表 key', () => {
  for (const cat of cats) {
    assert.equal(isValidBreed(cat.breed), true, `${cat.name} 的 breed 非法：${cat.breed}`);
    if (cat.breed !== null) assert.ok(BREED_KEYS.includes(cat.breed));
  }
  // 至少有一个未知品种（null）与一个混血，保证看板「未知不统计」「混血展示」可演示
  assert.ok(cats.some((cat) => cat.breed === null));
  assert.ok(cats.some((cat) => cat.breed === 'mixed'));
});

test('种子猫：isMissing / isInCatStar 互斥，失踪 1、喵星 2、领养 1', () => {
  for (const cat of cats) {
    assert.equal(typeof cat.isMissing, 'boolean');
    assert.equal(cat.isMissing && cat.isInCatStar, false, `${cat.name} 不能同时失踪与喵星`);
  }
  assert.equal(cats.filter((cat) => cat.isMissing).length, 1);
  assert.equal(cats.filter((cat) => cat.isInCatStar).length, 2);
  assert.equal(cats.filter((cat) => cat.isAdopted).length, 1);
});

test('种子猫：四个时间戳与状态一致（本月事件有数，喵星时间在往月）', () => {
  const start = monthStart(SEED_NOW);
  for (const cat of cats) {
    if (cat.isAdopted) assert.equal(typeof cat.adoptedAt, 'number');
    else assert.equal(cat.adoptedAt, null);
    if (cat.isMissing) assert.equal(typeof cat.missingAt, 'number');
    else assert.equal(cat.missingAt, null);
    if (cat.isNeutered) assert.equal(typeof cat.neuteredAt, 'number');
    else assert.equal(cat.neuteredAt, null);
    if (cat.isInCatStar) {
      assert.equal(typeof cat.catStarAt, 'number');
      assert.ok(cat.catStarAt < start, '喵星时间在往月 → 本月喵星为 0');
    } else {
      assert.equal(cat.catStarAt, null);
    }
    assert.equal(cat.favoriteTotal, 0);
  }
});

test('种子数据看板口径与 PRD §4.4 期望一致', () => {
  const stats = computeStats(cats, { now: SEED_NOW });
  assert.equal(stats.total, 10);
  assert.equal(stats.existing, 7);
  assert.equal(stats.adopted, 1);
  assert.equal(stats.missing, 1);
  assert.equal(stats.catStar, 2);
  assert.deepEqual(stats.neuter.all, { n: 6, d: 10, rate: 60 });
  assert.deepEqual(stats.neuter.existing, { n: 4, d: 7, rate: 57 });
  assert.deepEqual(stats.adoption, { n: 1, d: 10, rate: 10 });
  assert.deepEqual(stats.gender, {
    male: { n: 5, pct: 50 },
    female: { n: 4, pct: 40 },
    unknown: { n: 1, pct: 10 },
  });
  assert.equal(stats.month.new, 10);
  assert.equal(stats.month.adopted, 1);
  assert.equal(stats.month.neutered, 4);
  assert.equal(stats.month.missing, 1);
  assert.equal(stats.month.catStar, 0);
  // 品种分布：有猫的才显示，未知不显示，数量降序
  assert.deepEqual(stats.breeds, [
    { breed: 'black', count: 2 },
    { breed: 'orange', count: 2 },
    { breed: 'american_tabby', count: 1 },
    { breed: 'british_silver', count: 1 },
    { breed: 'calico', count: 1 },
    { breed: 'mixed', count: 1 },
    { breed: 'white', count: 1 },
  ]);
});

test('种子关系：3–4 条、规范存储（aId<bId、_id=aId_bId、type 合法、seeded）', () => {
  assert.ok(RELATION_SEEDS.length >= 3 && RELATION_SEEDS.length <= 4);
  assert.equal(relations.length, RELATION_SEEDS.length);
  const pairs = new Set();
  for (const row of relations) {
    assert.equal(row.aId < row.bId, true, `${row._id} 必须 aId<bId`);
    assert.equal(row._id, `${row.aId}_${row.bId}`);
    assert.equal(isValidType(row.type), true);
    assert.equal(row.seeded, true);
    assert.equal(row.createdBy, owner._id);
    assert.equal(pairs.has(row._id), false, '一对猫只能一条关系');
    pairs.add(row._id);
    assert.ok(catById[row.aId] && catById[row.bId], '关系两端必须是种子猫');
    // 关系目标必须 approved && !deleted
    assert.equal(catById[row.aId].status, 'approved');
    assert.equal(catById[row.bId].status, 'approved');
    assert.equal(catById[row.aId].deleted, false);
    assert.equal(catById[row.bId].deleted, false);
  }
});

test('种子关系：类型与「被描述猫」性别自洽（不会出现公猫是妈妈）', () => {
  for (const row of relations) {
    // type 描述 bId 相对 aId：以 bId 的性别作为 targetSex 校验用户可选性
    assert.equal(validateTypeForSex(row.type, catById[row.bId].sex), true, `${row._id} type=${row.type}`);
  }
});

test('种子关系语义：妈妈/孩子/朋友双边推导正确', async () => {
  const db = createFakeDb({ cats, cat_relations: relations });
  const relOf = async (id) => {
    const out = await relationsForCat(db, catById[id]);
    return out.map((row) => ({ name: row.name, type: row.type }));
  };

  // 小灰(2) 页面：三花(3) 是妈妈；三花页面反向显示小灰是女儿
  assert.deepEqual(await relOf('seed-cat-2'), [{ name: '三花', type: 'mother' }]);
  assert.deepEqual(await relOf('seed-cat-3'), [{ name: '小灰', type: 'daughter' }]);
  // 橘座(1) ↔ 团子(6) 朋友
  assert.deepEqual(await relOf('seed-cat-1'), [{ name: '团子', type: 'friend' }]);
  assert.deepEqual(await relOf('seed-cat-6'), [{ name: '橘座', type: 'friend' }]);
  // 大白(4) 页面：小叮当(7) 是儿子；小叮当页面反向显示大白是爸爸
  assert.deepEqual(await relOf('seed-cat-4'), [{ name: '小叮当', type: 'son' }]);
  assert.deepEqual(await relOf('seed-cat-7'), [{ name: '大白', type: 'father' }]);
  // 老黄(9) ↔ 阿黑(10) 朋友（字符串排序会交换 a/b，朋友对称）
  assert.deepEqual(await relOf('seed-cat-9'), [{ name: '阿黑', type: 'friend' }]);
  assert.deepEqual(await relOf('seed-cat-10'), [{ name: '老黄', type: 'friend' }]);
});

test('seed handler：重建种子猫/评论/关系，并清掉旧 seeded 关系', async () => {
  const db = createFakeDb({
    cats: [{ _id: 'user-cat', name: '用户猫', status: 'approved', deleted: false, seeded: false }],
    cat_relations: [
      { _id: 'seed-cat-1_seed-cat-2', aId: 'seed-cat-1', bId: 'seed-cat-2', type: 'friend', seeded: true },
      { _id: 'user-cat_other', aId: 'user-cat', bId: 'other', type: 'friend', seeded: false },
    ],
  });
  const out = await seed({ db, user: owner });

  assert.equal(out.cats, 10);
  assert.equal(out.comments, 25);
  assert.equal(out.relations, relations.length);
  const savedRelations = db.all('cat_relations');
  assert.equal(savedRelations.filter((row) => row.seeded).length, relations.length);
  assert.equal(savedRelations.some((row) => row._id === 'seed-cat-1_seed-cat-2'), false, '旧 seeded 关系被清理');
  assert.equal(savedRelations.some((row) => row._id === 'user-cat_other'), true, '非种子关系保留');
  assert.equal(db.get('cats', 'user-cat') !== null, true, '用户投稿猫保留');
});

test('reset：清空 cats/comments/cat_likes/cat_relations/cat_favorites', async () => {
  const db = createFakeDb({
    cats: [{ _id: 'seed-cat-1', seeded: true }],
    comments: [{ _id: 'seed-comment-1', seeded: true }],
    cat_likes: [{ _id: 'l1', catId: 'seed-cat-1' }],
    cat_relations: relations,
    cat_favorites: [{ _id: 'u1_seed-cat-1', userId: 'u1', catId: 'seed-cat-1' }],
  });
  const out = await reset({ db, user: owner });
  assert.deepEqual(out.removed, { cats: 1, comments: 1, likes: 1, relations: relations.length, favorites: 1 });
  assert.deepEqual(db.all('cat_relations'), []);
  assert.deepEqual(db.all('cat_favorites'), []);
});

test('seed handler：只清种子猫的收藏记录，用户投稿猫的收藏保留', async () => {
  const db = createFakeDb({
    cats: [{ _id: 'user-cat', name: '用户猫', status: 'approved', deleted: false, seeded: false }],
    cat_favorites: [
      { _id: 'u1_seed-cat-1', userId: 'u1', catId: 'seed-cat-1', createdAt: 1 },
      { _id: 'u1_user-cat', userId: 'u1', catId: 'user-cat', createdAt: 2 },
    ],
  });
  await seed({ db, user: owner });
  assert.deepEqual(db.all('cat_favorites').map((row) => row._id), ['u1_user-cat']);
});
