'use strict';

// 点赞数据对账（v2.13.5）：清掉已不存在用户的残留点赞、孤儿猫点赞，
// 并按真实 cat_likes 记录重算 likeTotal；现存用户（含 owner/体验用户）的点赞保留。
const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { reconcileLikes } = require('../handlers/maintenance');

const owner = { _id: 'o1', role: 'owner', nickname: 'owner' };
const admin = { _id: 'a1', role: 'admin', nickname: 'admin' };
const user = { _id: 'u1', role: 'user', nickname: '用户一' };

function cat(id, extra) {
  return Object.assign(
    { _id: id, name: id, status: 'approved', deleted: false, photos: [], likeTotal: 0 },
    extra || {}
  );
}

function like(userId, catId, count) {
  return { _id: `${userId}_${catId}`, userId, catId, count, createdAt: 100 };
}

test('reconcileLikes：删除不存在用户的残留点赞 + 孤儿猫点赞，并按真实记录重算 likeTotal', async () => {
  const db = createFakeDb({
    users: [owner, user],
    cats: [
      cat('c1', { likeTotal: 12 }), // 种子伪造 12，真实只剩 owner 3
      cat('c2', { likeTotal: 5 }), // 真实无点赞
      cat('c3', { likeTotal: 2 }), // 只有残留用户点赞
      cat('deleted-cat', { deleted: true, likeTotal: 2 }), // 已软删猫上的残留点赞
    ],
    cat_likes: [
      like('o1', 'c1', 3),
      like('u1', 'c1', 0),
      like('ghost', 'c1', 7),
      like('ghost', 'c3', 2),
      like('u1', 'missing-cat', 1),
      like('u1', 'deleted-cat', 2),
    ],
  });

  const out = await reconcileLikes({ db, user: owner });
  assert.equal(out.removedStaleUserLikes, 2, 'ghost 用户的两条（即使其中一条猫不存在，也按用户缺失先归类）');
  assert.equal(out.removedOrphanCatLikes, 2, '猫不存在 / 猫已软删的点赞行都要清');
  assert.equal(out.removedZeroCountLikes, 1, 'count=0 的无效行也要清（取消赞后的残留）');
  assert.equal(db.get('cats', 'c1').likeTotal, 3, '现存 owner 的 3 次真实点赞保留');
  assert.equal(db.get('cats', 'c2').likeTotal, 0);
  assert.equal(db.get('cats', 'c3').likeTotal, 0, '只剩残留用户点赞时归零');
  assert.equal(out.beforeTotal, 21, '包含已软删猫的 2');
  assert.equal(out.afterTotal, 3);
  assert.equal(db.all('cat_likes').filter((row) => row._id === 'o1_c1').length, 1, '现存用户点赞行不能删');
  assert.equal(db.all('cat_likes').filter((row) => row._id === 'u1_c1').length, 0, 'count=0 行已清理');
});

test('reconcileLikes：幂等；所有猫都没有真实点赞时全部归零', async () => {
  const db = createFakeDb({
    users: [owner],
    cats: [cat('c1', { likeTotal: 12 }), cat('c2', { likeTotal: 21 })],
    cat_likes: [like('ghost', 'c1', 12)],
  });
  const first = await reconcileLikes({ db, user: owner });
  assert.equal(first.afterTotal, 0);
  assert.equal(db.get('cats', 'c1').likeTotal, 0);
  assert.equal(db.get('cats', 'c2').likeTotal, 0);

  const second = await reconcileLikes({ db, user: owner });
  assert.equal(second.removedStaleUserLikes, 0);
  assert.equal(second.catsAdjusted, 0);
  assert.equal(second.beforeTotal, 0);
  assert.equal(second.afterTotal, 0);
});

test('reconcileLikes：非 owner 拒绝；owner 校验通过', async () => {
  const db = createFakeDb({ users: [owner, admin], cats: [cat('c1', { likeTotal: 1 })], cat_likes: [] });
  await assert.rejects(
    () => reconcileLikes({ db, user: admin }),
    (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.owner.only'
  );
  await assert.rejects(
    () => reconcileLikes({ db, user }),
    (e) => e.code === 'FORBIDDEN'
  );
});

// ---------- 删猫/注销的计数生命周期 ----------
const { deleteCat } = require('../handlers/cats-admin');
const { deleteAccount } = require('../handlers/account');

test('deleteCat：清理该猫的点赞明细/收藏/评论（以前漏了 cat_likes）', async () => {
  const db = createFakeDb({
    users: [admin],
    cats: [cat('c1', { likeTotal: 3, favoriteTotal: 1 })],
    cat_likes: [
      { _id: 'u1_c1', userId: 'u1', catId: 'c1', count: 1, createdAt: 1 },
      { _id: 'u2_c1', userId: 'u2', catId: 'c1', count: 2, createdAt: 2 },
    ],
    cat_favorites: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 1 }],
    comments: [
      { _id: 'cm1', catId: 'c1', userId: 'u1', content: '可爱', deleted: false, createdAt: 1 },
      { _id: 'cm2', catId: 'other', userId: 'u1', content: '别的猫', deleted: false, createdAt: 2 },
    ],
  });
  const out = await deleteCat({ db, user: admin, payload: { id: 'c1' } });
  assert.deepEqual(out, { deleted: true });
  assert.equal(db.get('cats', 'c1').deleted, true);
  assert.equal(db.get('cats', 'c1').likeTotal, 0, '删猫后 likeTotal 归零（明细已清）');
  assert.equal(db.get('cats', 'c1').favoriteTotal, 0, '删猫后 favoriteTotal 归零');
  assert.equal(db.all('cat_likes').filter((row) => row.catId === 'c1').length, 0, '点赞明细要清');
  assert.equal(db.all('cat_favorites').filter((row) => row.catId === 'c1').length, 0);
  assert.equal(db.get('comments', 'cm1').deleted, true, '该猫评论软删');
  assert.equal(db.get('comments', 'cm2').deleted, false, '别的猫评论不受影响');
});

test('deleteAccount：>100 条点赞也能全部删除并回补每只猫 likeTotal', async () => {
  const cats = [];
  const likes = [];
  for (let i = 0; i < 120; i += 1) {
    const catId = `c${i}`;
    cats.push(cat(catId, { likeTotal: 1 }));
    likes.push({ _id: `u1_${catId}`, userId: 'u1', catId, count: 1, createdAt: i });
  }
  const db = createFakeDb({
    users: [{ _id: 'u1', role: 'user', nickname: '普通用户' }],
    cats,
    cat_likes: likes,
    comments: [],
    cat_favorites: [],
  });
  const out = await deleteAccount({ db, user: { _id: 'u1', role: 'user' } });
  assert.equal(out.deleted, true);
  assert.equal(db.all('cat_likes').length, 0, '120 条点赞全部删除');
  const notZero = db.all('cats').filter((row) => row.likeTotal !== 0);
  assert.equal(notZero.length, 0, '所有被点赞猫的 likeTotal 都回补为 0');
  assert.equal(db.get('users', 'u1'), null, '用户文档删除');
});

// ---------- 收藏对账 ----------
const { reconcileFavorites } = require('../handlers/maintenance');

test('reconcileFavorites：清理不存在用户/非 approved 猫的收藏行，并按真实行数重算 favoriteTotal', async () => {
  const db = createFakeDb({
    users: [owner, user],
    cats: [
      cat('c1', { favoriteTotal: 12 }),
      cat('c2', { favoriteTotal: 2, status: 'rejected' }),
      cat('c3', { favoriteTotal: 0 }),
    ],
    cat_favorites: [
      { _id: 'o1_c1', userId: 'o1', catId: 'c1', createdAt: 1 },
      { _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 2 },
      { _id: 'ghost_c1', userId: 'ghost', catId: 'c1', createdAt: 3 },
      { _id: 'u1_c2', userId: 'u1', catId: 'c2', createdAt: 4 },
      { _id: 'u1_missing', userId: 'u1', catId: 'missing', createdAt: 5 },
    ],
  });
  const out = await reconcileFavorites({ db, user: owner });
  assert.equal(out.removedStaleUserFavorites, 1);
  assert.equal(out.removedOrphanCatFavorites, 2, '非 approved 猫 + 不存在猫的收藏都要清');
  assert.equal(db.get('cats', 'c1').favoriteTotal, 2, '现存两条真实收藏保留');
  assert.equal(db.get('cats', 'c2').favoriteTotal, 0);
  assert.equal(db.all('cat_favorites').map((row) => row._id).sort().join(','), 'o1_c1,u1_c1');
  // 幂等
  const second = await reconcileFavorites({ db, user: owner });
  assert.equal(second.catsAdjusted, 0);
  assert.equal(second.removedStaleUserFavorites, 0);
});

// ---------- 删除失败时计数不能乱扣 ----------
test('deleteAccount：点赞明细删除失败时不扣 likeTotal（计数器与明细保持一致）', async () => {
  const base = createFakeDb({
    users: [{ _id: 'u1', role: 'user', nickname: '普通用户' }],
    cats: [cat('c1', { likeTotal: 2 })],
    cat_likes: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', count: 2, createdAt: 1 }],
    comments: [],
    cat_favorites: [],
  });
  const db = {
    ...base,
    collection(name) {
      const c = base.collection(name);
      if (name !== 'cat_likes') return c;
      return {
        ...c,
        where(cond) {
          const q = c.where(cond);
          const origRemove = q.remove && q.remove.bind(q);
          return {
            ...q,
            remove: async () => {
              throw new Error('likes remove failed');
            },
            get: q.get && q.get.bind(q),
            limit: q.limit && q.limit.bind(q),
          };
        },
      };
    },
  };
  const out = await deleteAccount({ db, user: { _id: 'u1', role: 'user' } });
  assert.equal(out.deleted, true);
  assert.equal(base.get('cats', 'c1').likeTotal, 2, '明细没删掉，likeTotal 不能扣');
  assert.equal(base.all('cat_likes').length, 1, '明细仍在');
});

// ---------- 注销时撤回本人 pending/rejected 照片提交 ----------
test('deleteAccount：撤回本人在他人猫上的 pending/rejected 照片并清文件、回退封面', async () => {
  const deleted = [];
  const cloud = {
    getWXContext: () => ({ ENV: 'env-1' }),
    deleteFile: async ({ fileList }) => {
      deleted.push(...fileList);
      return { fileList: [] };
    },
  };
  const db = createFakeDb({
    users: [{ _id: 'u1', role: 'user', nickname: '普通用户' }],
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [
          { photoId: 'pa', fileId: 'cloud://env-1/a.jpg', uploaderId: 'u2', status: 'approved', createdAt: 1 },
          { photoId: 'pp', fileId: 'cloud://env-1/p.jpg', uploaderId: 'u1', status: 'pending', createdAt: 2 },
          { photoId: 'pr', fileId: 'cloud://env-1/r.jpg', uploaderId: 'u1', status: 'rejected', createdAt: 3 },
        ],
        coverPhotoId: 'pa',
      }),
    ],
    cat_likes: [],
    cat_favorites: [],
    comments: [],
  });
  const out = await deleteAccount({ db, cloud, user: { _id: 'u1', role: 'user' } });
  assert.equal(out.cleaned.photos, 2);
  assert.deepEqual(db.get('cats', 'c1').photos.map((p) => p.photoId), ['pa']);
  assert.deepEqual(deleted.sort(), ['cloud://env-1/p.jpg', 'cloud://env-1/r.jpg']);
  assert.equal(db.get('cats', 'c1').coverPhotoId, 'pa');
});

// ---------- 对账二次确认读失败：不能把保留行漏出总和 ----------
test('reconcileLikes：用户/猫二次确认读失败时保留该行并计入 likeTotal', async () => {
  const base = createFakeDb({
    users: [],
    cats: [cat('c1', { likeTotal: 0 })],
    cat_likes: [{ _id: 'new-user_c1', userId: 'new-user', catId: 'c1', count: 2, createdAt: 1 }],
  });
  const db = {
    ...base,
    collection(name) {
      const c = base.collection(name);
      if (name !== 'users') return c;
      return {
        ...c,
        doc(id) {
          const d = c.doc(id);
          return {
            ...d,
            get: async () => {
              throw new Error('transient read failed');
            },
          };
        },
      };
    },
  };
  const out = await reconcileLikes({ db, user: owner });
  assert.equal(out.unknownReads, 1);
  assert.equal(base.all('cat_likes').length, 1, '读失败不能删行');
  assert.equal(base.get('cats', 'c1').likeTotal, 2, '保留行必须计入总数');
});

// ---------- 清理历史软删猫评论 ----------
const { cleanupDeletedCatComments } = require('../handlers/maintenance');

test('cleanupDeletedCatComments：软删猫的历史评论被软删，正常猫不受影响', async () => {
  const db = createFakeDb({
    users: [owner],
    cats: [cat('dead', { deleted: true }), cat('alive')],
    comments: [
      { _id: 'm1', catId: 'dead', userId: 'u1', content: 'x', deleted: false },
      { _id: 'm2', catId: 'alive', userId: 'u1', content: 'y', deleted: false },
    ],
  });
  const out = await cleanupDeletedCatComments({ db, user: owner });
  assert.equal(out.deletedCats, 1);
  assert.equal(out.comments, 1);
  assert.equal(db.get('comments', 'm1').deleted, true);
  assert.equal(db.get('comments', 'm2').deleted, false);
});
