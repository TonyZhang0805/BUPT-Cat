const test = require('node:test');
const assert = require('node:assert');
const { seed } = require('../handlers/seed');

// 内存假 db：cats / comments / cat_likes / config 四个集合。
// 支持 where(cond).remove()、add()、doc(id).update()，并记录每次 remove 的 where 条件。
function makeDb({ cats = [], comments = [], likes = [], config = { _id: 'app' }, withInCommand = true } = {}) {
  const store = {
    cats: new Map(cats.map((c) => [c._id, JSON.parse(JSON.stringify(c))])),
    comments: new Map(comments.map((c) => [c._id, JSON.parse(JSON.stringify(c))])),
    cat_likes: new Map(likes.map((l) => [l._id, JSON.parse(JSON.stringify(l))])),
    config: new Map([['app', JSON.parse(JSON.stringify(config))]]),
  };
  const removeCalls = [];
  const inserted = [];
  const updates = [];

  const match = (doc, cond) =>
    Object.keys(cond).every((key) => {
      const expected = cond[key];
      if (expected && typeof expected === 'object' && '__in' in expected) {
        return expected.__in.indexOf(doc[key]) >= 0;
      }
      return doc[key] === expected;
    });

  const collection = (name) => {
    if (!store[name]) store[name] = new Map();
    const col = store[name];
    return {
      where(cond) {
        return {
          async remove() {
            removeCalls.push({ name, where: cond });
            const hits = [...col.values()].filter((doc) => match(doc, cond));
            hits.forEach((doc) => col.delete(doc._id));
            return { stats: { removed: hits.length } };
          },
        };
      },
      async add({ data }) {
        if (!data._id) throw new Error('seed 文档应带固定 _id');
        if (col.has(data._id)) throw new Error('duplicate key');
        col.set(data._id, JSON.parse(JSON.stringify(data)));
        inserted.push({ name, data });
        return { _id: data._id };
      },
      doc(id) {
        return {
          async update({ data }) {
            updates.push({ name, id, data });
            const doc = col.get(id);
            if (!doc) throw new Error('not found');
            Object.assign(doc, data);
            return { stats: { updated: 1 } };
          },
        };
      },
    };
  };

  const command = withInCommand ? { in: (list) => ({ __in: list }) } : {};
  return { store, removeCalls, inserted, updates, command, collection };
}

const owner = { _id: 'o1', role: 'owner', nickname: '创建者' };

function seededDb() {
  return makeDb({
    cats: [
      { _id: 'seed-cat-1', name: '旧橘座', campus: 'xitucheng', status: 'approved', deleted: false, seeded: true },
      { _id: 'user-cat-9', name: '用户投稿猫', campus: 'xitucheng', status: 'approved', deleted: false, seeded: false },
    ],
    comments: [
      { _id: 'seed-comment-old', catId: 'seed-cat-1', content: '旧种子评论', deleted: false, seeded: true },
      { _id: 'user-comment-9', catId: 'user-cat-9', userId: 'u1', content: '真实评论', deleted: false },
    ],
    likes: [
      { _id: 'like-seed-1', userId: 'u1', catId: 'seed-cat-1', count: 3 },
      { _id: 'like-user-9', userId: 'u2', catId: 'user-cat-9', count: 2 },
    ],
  });
}

test('seed：只清种子猫（seed-cat-*）的 cat_likes，不能删用户投稿猫的真实点赞', async () => {
  const db = seededDb();
  const out = await seed({ db, user: owner });

  assert.equal(out.cats, 10);
  assert.equal(out.comments, 25);

  // 用户投稿猫（非种子）与它的点赞记录必须原样保留
  assert.equal(db.store.cats.has('user-cat-9'), true, '用户投稿猫不能被 seed 删除');
  assert.equal(db.store.cats.get('user-cat-9').name, '用户投稿猫');
  assert.equal(db.store.cat_likes.has('like-user-9'), true, '用户投稿猫的点赞不能被清掉');
  assert.equal(db.store.cat_likes.get('like-user-9').count, 2);

  // 种子猫的点赞记录被清掉
  assert.equal(db.store.cat_likes.has('like-seed-1'), false);
  assert.equal(db.store.cat_likes.size, 1, 'cat_likes 里只应剩用户投稿猫那一条');

  // cat_likes 的 where 必须是「catId in 种子猫 id」，不能用 exists 清全库
  const likeRemoves = db.removeCalls.filter((c) => c.name === 'cat_likes');
  assert.ok(likeRemoves.length >= 1);
  for (const call of likeRemoves) {
    assert.equal(call.where && typeof call.where.catId === 'object', true, 'cat_likes 必须按 catId 过滤');
    assert.equal('__exists' in call.where.catId, false, '不能退回 exists 清全库（旧实现的 bug）');
    assert.ok(Array.isArray(call.where.catId.__in), '应使用 in(种子猫 id)');
  }
  const seedIds = likeRemoves[0].where.catId.__in;
  assert.equal(seedIds.length, 10);
  for (let i = 1; i <= 10; i += 1) {
    assert.ok(seedIds.includes(`seed-cat-${i}`), `应包含 seed-cat-${i}`);
  }

  // 旧种子猫 / 评论按 seeded:true 清理，用户评论保留
  const catRemoves = db.removeCalls.filter((c) => c.name === 'cats');
  assert.deepEqual(catRemoves[0].where, { seeded: true });
  const commentRemoves = db.removeCalls.filter((c) => c.name === 'comments');
  assert.deepEqual(commentRemoves[0].where, { seeded: true });
  assert.equal(db.store.comments.has('user-comment-9'), true, '用户评论不能被 seed 删除');

  // 种子猫被重新插入，config.seededAt 被更新
  assert.equal(db.inserted.filter((x) => x.name === 'cats').length, 10);
  assert.equal(db.inserted.filter((x) => x.name === 'comments').length, 25);
  const configUpdate = db.updates.filter((x) => x.name === 'config')[0];
  assert.ok(configUpdate, '应写 config.seededAt');
  assert.equal(typeof configUpdate.data.seededAt, 'number');
});

test('seed：非 owner → FORBIDDEN，且不写库', async () => {
  const db = seededDb();
  await assert.rejects(
    () => seed({ db, user: { _id: 'u1', role: 'user' } }),
    (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.owner.only'
  );
  assert.equal(db.removeCalls.length, 0);
  assert.equal(db.inserted.length, 0);
  assert.equal(db.updates.length, 0);
});

test('seed：环境不支持 command.in 时退化为逐个种子猫 id 清理，仍不碰用户投稿猫的点赞', async () => {
  const db = makeDb({
    cats: [],
    comments: [],
    likes: [
      { _id: 'like-seed-1', userId: 'u1', catId: 'seed-cat-1', count: 3 },
      { _id: 'like-user-9', userId: 'u2', catId: 'user-cat-9', count: 2 },
    ],
    withInCommand: false,
  });
  await seed({ db, user: owner });

  const likeRemoves = db.removeCalls.filter((c) => c.name === 'cat_likes');
  assert.ok(likeRemoves.length >= 10, '应对 10 个种子猫 id 逐个 remove');
  const ids = new Set();
  for (const call of likeRemoves) {
    assert.equal(typeof call.where.catId, 'string', '逐个清理时 where 必须是单个 catId 字符串');
    assert.ok(call.where.catId.startsWith('seed-cat-'), '只允许清理种子猫');
    ids.add(call.where.catId);
  }
  assert.equal(ids.size, 10);
  assert.equal(db.store.cat_likes.has('like-user-9'), true, '用户投稿猫的点赞不能被连带删除');
  assert.equal(db.store.cat_likes.has('like-seed-1'), false);
});
