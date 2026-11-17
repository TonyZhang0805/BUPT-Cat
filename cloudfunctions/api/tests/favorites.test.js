'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { favorite, unfavorite, listFavorites, favoriteId } = require('../handlers/favorites');

function cat(id, extra) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    breed: null,
    photos: [],
    coverPhotoId: null,
    favoriteTotal: 0,
    likeTotal: 0,
    ...extra,
  };
}

const USER = { _id: 'u1', role: 'user' };

test('favorite：首次收藏 → favorited=true、favoriteTotal=1，写入固定 _id 记录', async () => {
  const db = createFakeDb({ cats: [cat('c1')] });
  const out = await favorite({ db, user: USER, payload: { catId: 'c1' } });

  assert.deepEqual(out, { favorited: true, favoriteTotal: 1 });
  assert.equal(db.get('cats', 'c1').favoriteTotal, 1);
  const row = db.get('cat_favorites', favoriteId('u1', 'c1'));
  assert.ok(row);
  assert.equal(row._id, 'u1_c1');
  assert.equal(row.userId, 'u1');
  assert.equal(row.catId, 'c1');
  assert.equal(typeof row.createdAt, 'number');
});

test('favorite：重复收藏幂等，不重复加计数、不新增记录', async () => {
  const db = createFakeDb({ cats: [cat('c1')], cat_favorites: [] });
  await favorite({ db, user: USER, payload: { catId: 'c1' } });
  const second = await favorite({ db, user: USER, payload: { catId: 'c1' } });
  await favorite({ db, user: USER, payload: { catId: 'c1' } });

  assert.deepEqual(second, { favorited: true, favoriteTotal: 1 });
  assert.equal(db.get('cats', 'c1').favoriteTotal, 1);
  assert.equal(db.all('cat_favorites').length, 1);
});

test('favorite：集合不存在时先 ensureCollection 再写（strict db）', async () => {
  const db = createFakeDb({ cats: [cat('c1')] }, { strictCollections: true });
  const out = await favorite({ db, user: USER, payload: { catId: 'c1' } });
  assert.equal(out.favoriteTotal, 1);
  assert.deepEqual(db.state.creates, ['cat_favorites']);
});

test('favorite：待审 / 已删 / 不存在 → NOT_FOUND', async () => {
  for (const target of [cat('c1', { status: 'pending' }), cat('c1', { deleted: true })]) {
    const db = createFakeDb({ cats: [target] });
    await assert.rejects(
      () => favorite({ db, user: USER, payload: { catId: 'c1' } }),
      (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
    );
  }
  const db = createFakeDb({ cats: [] });
  await assert.rejects(
    () => favorite({ db, user: USER, payload: { catId: 'ghost' } }),
    (e) => e.code === 'NOT_FOUND'
  );
});

test('favorite：喵星猫也可收藏', async () => {
  const db = createFakeDb({ cats: [cat('c1', { isInCatStar: true })] });
  const out = await favorite({ db, user: USER, payload: { catId: 'c1' } });
  assert.equal(out.favoriteTotal, 1);
});

test('unfavorite：取消收藏 → 记录删除、计数 -1，再次取消幂等', async () => {
  const db = createFakeDb({ cats: [cat('c1')] });
  await favorite({ db, user: USER, payload: { catId: 'c1' } });
  const out = await unfavorite({ db, user: USER, payload: { catId: 'c1' } });

  assert.deepEqual(out, { favorited: false, favoriteTotal: 0 });
  assert.equal(db.get('cat_favorites', 'u1_c1'), null);
  assert.equal(db.get('cats', 'c1').favoriteTotal, 0);

  const again = await unfavorite({ db, user: USER, payload: { catId: 'c1' } });
  assert.deepEqual(again, { favorited: false, favoriteTotal: 0 });
});

test('unfavorite：并发/连点两次只扣 1 次（M3）', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { favoriteTotal: 5 })],
    cat_favorites: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 1 }],
  });
  await Promise.all([
    unfavorite({ db, user: USER, payload: { catId: 'c1' } }),
    unfavorite({ db, user: USER, payload: { catId: 'c1' } }),
  ]);
  assert.equal(db.get('cats', 'c1').favoriteTotal, 4, '只能扣一次');
  assert.equal(db.get('cat_favorites', 'u1_c1'), null);
});

test('unfavorite：没收藏过时不动计数', async () => {
  const db = createFakeDb({ cats: [cat('c1', { favoriteTotal: 5 })] });
  const out = await unfavorite({ db, user: USER, payload: { catId: 'c1' } });
  assert.deepEqual(out, { favorited: false, favoriteTotal: 5 });
  assert.equal(db.get('cats', 'c1').favoriteTotal, 5);
});

test('unfavorite：计数异常（已为 0 但记录存在）时负数兜底钉回 0', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { favoriteTotal: 0 })],
    cat_favorites: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 1 }],
  });
  const out = await unfavorite({ db, user: USER, payload: { catId: 'c1' } });
  assert.deepEqual(out, { favorited: false, favoriteTotal: 0 });
  assert.equal(db.get('cats', 'c1').favoriteTotal, 0);
});

test('favorite：多个用户互不影响（一人一猫一条）', async () => {
  const db = createFakeDb({ cats: [cat('c1')] });
  await favorite({ db, user: { _id: 'u1', role: 'user' }, payload: { catId: 'c1' } });
  const second = await favorite({ db, user: { _id: 'u2', role: 'user' }, payload: { catId: 'c1' } });
  assert.equal(second.favoriteTotal, 2);
  assert.equal(db.all('cat_favorites').length, 2);
});

test('listFavorites：total=全部校区有效收藏数，cats 按 campus 过滤，带 myFavorited', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', { name: '西土城猫', campus: 'xitucheng', favoriteTotal: 3, likeTotal: 20, createdAt: 1 }),
      cat('c2', { name: '沙河猫', campus: 'shahe', favoriteTotal: 2, likeTotal: 10, createdAt: 2 }),
      cat('c3', { name: '待审猫', status: 'pending' }),
      cat('c4', { name: '已删猫', deleted: true }),
    ],
    cat_favorites: [
      { _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 100 },
      { _id: 'u1_c2', userId: 'u1', catId: 'c2', createdAt: 200 },
      { _id: 'u1_c3', userId: 'u1', catId: 'c3', createdAt: 300 },
      { _id: 'u1_c4', userId: 'u1', catId: 'c4', createdAt: 400 },
      { _id: 'u2_c1', userId: 'u2', catId: 'c1', createdAt: 500 },
    ],
  });

  const all = await listFavorites({ db, user: USER, payload: {} });
  assert.equal(all.total, 2, '只统计 approved 且未删的收藏（全部校区）');
  assert.deepEqual(all.cats.map((c) => c._id), ['c1', 'c2'], '与首页一致：按点赞数排序');
  assert.equal(all.cats.every((c) => c.myFavorited === true), true);
  assert.equal(all.cats.find((c) => c._id === 'c1').favoriteTotal, 3);

  const shahe = await listFavorites({ db, user: USER, payload: { campus: 'shahe' } });
  assert.equal(shahe.total, 2, '校区过滤不影响顶部总数（全部校区）');
  assert.deepEqual(shahe.cats.map((c) => c._id), ['c2']);

  const empty = await listFavorites({ db, user: USER, payload: { campus: 'xitucheng' } });
  assert.deepEqual(empty.cats.map((c) => c._id), ['c1']);
});

test('listFavorites：集合不存在 → 空列表（不抛错）', async () => {
  const db = createFakeDb({ cats: [cat('c1')] }, { strictCollections: true });
  const out = await listFavorites({ db, user: USER, payload: {} });
  assert.deepEqual(out, { cats: [], total: 0 });
});

test('listFavorites：非法 campus → VALIDATION err.cat.campusInvalid', async () => {
  const db = createFakeDb({ cats: [] });
  await assert.rejects(
    () => listFavorites({ db, user: USER, payload: { campus: 'beijing' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.campusInvalid'
  );
});

test('listFavorites：排序与首页同口径（sort=newest 按猫创建时间，非法值回退 likes）', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', { name: '新猫', likeTotal: 1, createdAt: 200 }),
      cat('c2', { name: '热猫', likeTotal: 9, createdAt: 100 }),
    ],
    cat_favorites: [
      { _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 10 },
      { _id: 'u1_c2', userId: 'u1', catId: 'c2', createdAt: 20 },
    ],
  });

  const likes = await listFavorites({ db, user: USER, payload: {} });
  assert.deepEqual(likes.cats.map((c) => c._id), ['c2', 'c1'], '默认按点赞数');

  const newest = await listFavorites({ db, user: USER, payload: { sort: 'newest' } });
  assert.deepEqual(newest.cats.map((c) => c._id), ['c1', 'c2'], 'newest 按猫 createdAt');

  const invalid = await listFavorites({ db, user: USER, payload: { sort: 'hot' } });
  assert.deepEqual(invalid.cats.map((c) => c._id), ['c2', 'c1'], '非法 sort 回退 likes');
  assert.equal(newest.total, 2);
});

test('listFavorites：campus 与 sort 组合、点赞并列按 createdAt 兜底', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', { campus: 'xitucheng', likeTotal: 5, createdAt: 100 }),
      cat('c2', { campus: 'shahe', likeTotal: 5, createdAt: 300 }),
      cat('c3', { campus: 'xitucheng', likeTotal: 9, createdAt: 50 }),
    ],
    cat_favorites: [
      { _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 1 },
      { _id: 'u1_c2', userId: 'u1', catId: 'c2', createdAt: 2 },
      { _id: 'u1_c3', userId: 'u1', catId: 'c3', createdAt: 3 },
    ],
  });

  const shaheNewest = await listFavorites({ db, user: USER, payload: { campus: 'shahe', sort: 'newest' } });
  assert.deepEqual(shaheNewest.cats.map((c) => c._id), ['c2']);
  assert.equal(shaheNewest.total, 3, 'total 仍是全部校区');

  // likes 并列 5：createdAt 新的 c2 在前；c3 赞最多在最前
  const allLikes = await listFavorites({ db, user: USER, payload: { campus: 'all', sort: 'likes' } });
  assert.deepEqual(allLikes.cats.map((c) => c._id), ['c3', 'c2', 'c1']);
});
