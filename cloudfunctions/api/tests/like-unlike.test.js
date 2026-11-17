const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { like, unlike, getCat, listCats } = require('../handlers/cats');

// 极简内存版云数据库：够 cats.js 的 doc.get/doc.update/add/where.get 用
// 支持 db.command.inc / db.command.in 两种指令对象
function makeDb(initial) {
  const store = {};
  for (const name of Object.keys(initial)) {
    store[name] = new Map(
      initial[name].map((doc) => [doc._id, JSON.parse(JSON.stringify(doc))])
    );
  }
  const applyData = (target, data) => {
    for (const key of Object.keys(data)) {
      const value = data[key];
      if (value && typeof value === 'object' && '__inc' in value) {
        target[key] = (target[key] || 0) + value.__inc;
      } else {
        target[key] = value;
      }
    }
  };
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
      doc(id) {
        return {
          async get() {
            if (!col.has(id)) throw new Error('document not found');
            return { data: col.get(id) };
          },
          async update({ data }) {
            if (!col.has(id)) return { stats: { updated: 0 } };
            applyData(col.get(id), data);
            return { stats: { updated: 1 } };
          },
        };
      },
      async add({ data }) {
        if (col.has(data._id)) throw new Error('duplicate key');
        col.set(data._id, JSON.parse(JSON.stringify(data)));
        return { _id: data._id };
      },
      where(cond) {
        const rows = () => [...col.values()].filter((doc) => match(doc, cond));
        return {
          limit() {
            return this;
          },
          async get() {
            return { data: rows() };
          },
          async update({ data }) {
            const hit = rows();
            hit.forEach((doc) => applyData(doc, data));
            return { stats: { updated: hit.length } };
          },
          async remove() {
            const hit = rows();
            hit.forEach((doc) => col.delete(doc._id));
            return { stats: { removed: hit.length } };
          },
        };
      },
    };
  };
  return {
    store,
    command: { inc: (n) => ({ __inc: n }), in: (list) => ({ __in: list }) },
    collection,
    counts(name) {
      return new Map(store[name] || []);
    },
  };
}

const CAT = {
  _id: 'cat-1',
  name: '橘座',
  campus: 'xitucheng',
  status: 'approved',
  deleted: false,
  isInCatStar: false,
  likeTotal: 0,
  photos: [],
  createdAt: 1,
};

const USER = { _id: 'u-1', role: 'user', nickname: '小鱼干' };

function catOf(db) {
  return db.store.cats.get('cat-1');
}

test('like：第一次点赞 → 个人 count=1、likeTotal=1', async () => {
  const db = makeDb({ cats: [CAT], cat_likes: [] });
  const res = await like({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(res, { count: 1, likeTotal: 1 });
  assert.equal(catOf(db).likeTotal, 1);
  assert.equal(db.store.cat_likes.get('u-1_cat-1').count, 1);
});

test('like：同一用户重复点赞 → 累加，不新增记录', async () => {
  const db = makeDb({ cats: [CAT], cat_likes: [] });
  await like({ db, user: USER, payload: { catId: 'cat-1' } });
  await like({ db, user: USER, payload: { catId: 'cat-1' } });
  const res = await like({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(res, { count: 3, likeTotal: 3 });
  assert.equal(db.store.cat_likes.size, 1);
});

test('unlike：点过 3 次可以取消 1 次 → count=2、likeTotal=2', async () => {
  const db = makeDb({ cats: [{ ...CAT, likeTotal: 3 }], cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 3 }] });
  const res = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(res, { count: 2, likeTotal: 2 });
});

test('unlike：取消到自己点过的上限后，再点不会把 likeTotal 扣成负数', async () => {
  const db = makeDb({ cats: [{ ...CAT, likeTotal: 1 }], cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 1 }] });
  const first = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(first, { count: 0, likeTotal: 0 });
  const second = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(second, { count: 0, likeTotal: 0 });
  assert.equal(catOf(db).likeTotal, 0);
});

test('unlike：没点过赞时直接返回 0，不动 likeTotal', async () => {
  const db = makeDb({ cats: [{ ...CAT, likeTotal: 5 }], cat_likes: [] });
  const res = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(res, { count: 0, likeTotal: 5 });
  assert.equal(catOf(db).likeTotal, 5);
});

test('喵星猫：同样可以点赞与取消赞（owner 需求：纪念墙的猫也想给它点赞）', async () => {
  const db = makeDb({ cats: [{ ...CAT, isInCatStar: true, likeTotal: 21 }], cat_likes: [] });
  const liked = await like({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(liked, { count: 1, likeTotal: 22 });
  const unliked = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(unliked, { count: 0, likeTotal: 21 });
});

test('getCat：登录用户拿到 myLikeCount，未登录为 0', async () => {
  const db = makeDb({ cats: [{ ...CAT, likeTotal: 2 }], cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 2 }] });
  const asUser = await getCat({ db, user: USER, payload: { id: 'cat-1' } });
  assert.equal(asUser.cat.myLikeCount, 2);
  const asGuest = await getCat({ db, user: null, payload: { id: 'cat-1' } });
  assert.equal(asGuest.cat.myLikeCount, 0);
});

test('listCats：列表返回的每只猫都带 myLikeCount（没有记录的为 0）', async () => {
  const db = makeDb({
    cats: [
      { ...CAT, _id: 'cat-1', likeTotal: 2 },
      { ...CAT, _id: 'cat-2', name: '三花', likeTotal: 5 },
    ],
    cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 2 }],
  });
  const res = await listCats({ db, user: USER, payload: { tab: 'xitucheng', sort: 'likes' } });
  const byId = {};
  res.cats.forEach((cat) => {
    byId[cat._id] = cat.myLikeCount;
  });
  assert.deepEqual(byId, { 'cat-1': 2, 'cat-2': 0 });
});

// ---------- 并发取消赞（CAS） ----------

test('unlike：两个请求并发取消最后一个赞 → count=0，likeTotal 只扣 1 次', async () => {
  for (let i = 0; i < 5; i += 1) {
    const db = createFakeDb(
      {
        cats: [{ ...CAT, likeTotal: 1 }],
        cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 1 }],
      },
      { latency: { get: 2, update: 2 } }
    );
    const results = await Promise.all([
      unlike({ db, user: USER, payload: { catId: 'cat-1' } }),
      unlike({ db, user: USER, payload: { catId: 'cat-1' } }),
    ]);
    assert.equal(db.get('cats', 'cat-1').likeTotal, 0, 'likeTotal 只能扣 1 次');
    assert.equal(db.get('cat_likes', 'u-1_cat-1').count, 0);
    assert.deepEqual(results.map((r) => r.count), [0, 0]);
  }
});

test('unlike：count=3 时两个并发取消各扣一次 → count=1、likeTotal=1', async () => {
  const db = createFakeDb(
    {
      cats: [{ ...CAT, likeTotal: 3 }],
      cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 3 }],
    },
    { latency: { get: 2, update: 2 } }
  );
  const results = await Promise.all([
    unlike({ db, user: USER, payload: { catId: 'cat-1' } }),
    unlike({ db, user: USER, payload: { catId: 'cat-1' } }),
  ]);
  assert.deepEqual(results.map((r) => r.count).sort(), [1, 2]);
  assert.equal(db.get('cat_likes', 'u-1_cat-1').count, 1);
  assert.equal(db.get('cats', 'cat-1').likeTotal, 1);
});

test('unlike：条件更新连续冲突时返回当前值，且不扣 likeTotal', async () => {
  const db = createFakeDb({
    cats: [{ ...CAT, likeTotal: 5 }],
    cat_likes: [{ _id: 'u-1_cat-1', userId: 'u-1', catId: 'cat-1', count: 1 }],
  });
  // 模拟 CAS 永远不命中（极端并发）：where().update 恒返回 updated=0
  const origCollection = db.collection.bind(db);
  db.collection = (name) => {
    const col = origCollection(name);
    if (name === 'cat_likes' && typeof col.where === 'function') {
      col.where = () => ({ update: async () => ({ stats: { updated: 0 } }) });
    }
    return col;
  };
  const res = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(res, { count: 1, likeTotal: 5 });
  assert.equal(db.get('cats', 'cat-1').likeTotal, 5);
  assert.equal(db.get('cat_likes', 'u-1_cat-1').count, 1);
});
