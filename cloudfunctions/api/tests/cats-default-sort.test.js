const test = require('node:test');
const assert = require('node:assert');
const { listCats } = require('../handlers/cats');

// 极简内存版云数据库：listCats 用 where().limit().get()（cats / cat_likes）
function makeDb(initial) {
  const store = {};
  for (const name of Object.keys(initial)) {
    store[name] = new Map(initial[name].map((doc) => [doc._id, JSON.parse(JSON.stringify(doc))]));
  }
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
        const rows = () => [...col.values()].filter((doc) => match(doc, cond));
        return {
          limit() {
            return { get: async () => ({ data: rows() }) };
          },
          async get() {
            return { data: rows() };
          },
        };
      },
    };
  };
  return {
    store,
    command: { in: (list) => ({ __in: list }) },
    collection,
  };
}

const BASE = { campus: 'xitucheng', status: 'approved', deleted: false, photos: [], isInCatStar: false, likeTotal: 0 };

function cat(id, extra = {}) {
  return { ...BASE, _id: id, name: id, createdAt: 1, ...extra };
}

function seedDb() {
  return makeDb({
    cats: [
      cat('cat-low', { likeTotal: 3, createdAt: 150 }),
      cat('cat-high', { likeTotal: 9, createdAt: 200 }),
      cat('cat-tie-old', { likeTotal: 5, createdAt: 100 }),
      cat('cat-tie-new', { likeTotal: 5, createdAt: 300 }),
      cat('cat-shahe', { campus: 'shahe', likeTotal: 99 }),
      cat('cat-pending', { status: 'pending', likeTotal: 1000 }),
    ],
    cat_likes: [],
  });
}

test('listCats：不传 sort 时默认按赞最多（返回 sort=likes，likeTotal 降序，并列按 createdAt 降序）', async () => {
  const db = seedDb();
  const res = await listCats({ db, user: { _id: 'u1', role: 'user' }, payload: {} });

  assert.equal(res.sort, 'likes', '默认排序必须是 likes');
  assert.equal(res.tab, 'xitucheng', '默认 tab 仍为西土城');
  assert.deepEqual(
    res.cats.map((c) => c._id),
    ['cat-high', 'cat-tie-new', 'cat-tie-old', 'cat-low']
  );
  // 待审 / 他校区不进入列表
  assert.equal(res.cats.some((c) => c._id === 'cat-pending'), false);
  assert.equal(res.cats.some((c) => c._id === 'cat-shahe'), false);
});

test('listCats：显式传 sort=newest 时按创建时间降序，且返回值回显 sort', async () => {
  const db = seedDb();
  const res = await listCats({ db, user: null, payload: { sort: 'newest' } });

  assert.equal(res.sort, 'newest');
  assert.deepEqual(
    res.cats.map((c) => c._id),
    ['cat-tie-new', 'cat-high', 'cat-low', 'cat-tie-old']
  );
});

test('listCats：非法 sort 与 listFavorites 同口径，回退 likes', async () => {
  const res = await listCats({ db: seedDb(), user: null, payload: { sort: 'hot' } });
  assert.equal(res.sort, 'likes');
  assert.deepEqual(
    res.cats.map((c) => c._id),
    ['cat-high', 'cat-tie-new', 'cat-tie-old', 'cat-low']
  );
});
