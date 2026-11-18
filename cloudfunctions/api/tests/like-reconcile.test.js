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
  assert.equal(db.get('cats', 'c1').likeTotal, 3, '现存 owner 的 3 次真实点赞保留');
  assert.equal(db.get('cats', 'c2').likeTotal, 0);
  assert.equal(db.get('cats', 'c3').likeTotal, 0, '只剩残留用户点赞时归零');
  assert.equal(out.beforeTotal, 21, '包含已软删猫的 2');
  assert.equal(out.afterTotal, 3);
  assert.equal(db.all('cat_likes').filter((row) => row._id === 'o1_c1').length, 1, '现存用户点赞行不能删');
  assert.equal(db.all('cat_likes').filter((row) => row._id === 'u1_c1').length, 1, 'count=0 的现存用户行也保留');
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
