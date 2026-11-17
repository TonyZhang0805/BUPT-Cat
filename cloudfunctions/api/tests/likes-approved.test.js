const test = require('node:test');
const assert = require('node:assert');
const { like, unlike } = require('../handlers/cats');

// 极简内存版云数据库：cats / cat_likes，支持 doc.get/update/add、where.get、command.inc/in
function makeDb(initial) {
  const store = {};
  for (const name of Object.keys(initial)) {
    store[name] = new Map(initial[name].map((doc) => [doc._id, JSON.parse(JSON.stringify(doc))]));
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
        };
      },
    };
  };
  return {
    store,
    command: { inc: (n) => ({ __inc: n }), in: (list) => ({ __in: list }) },
    collection,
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
const catOf = (db, id) => db.store.cats.get(id);

test('like：待审（status=pending）的猫 → NOT_FOUND，不写点赞、不改 likeTotal（新保护）', async () => {
  const db = makeDb({ cats: [{ ...CAT, status: 'pending' }], cat_likes: [] });
  await assert.rejects(
    () => like({ db, user: USER, payload: { catId: 'cat-1' } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
  );
  assert.equal(catOf(db, 'cat-1').likeTotal, 0);
  assert.equal(db.store.cat_likes.size, 0);
});

test('unlike：待审（status=pending）的猫 → NOT_FOUND，不写点赞、不改 likeTotal', async () => {
  const db = makeDb({ cats: [{ ...CAT, status: 'pending', likeTotal: 3 }], cat_likes: [] });
  await assert.rejects(
    () => unlike({ db, user: USER, payload: { catId: 'cat-1' } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
  );
  assert.equal(catOf(db, 'cat-1').likeTotal, 3);
  assert.equal(db.store.cat_likes.size, 0);
});

test('喵星猫（approved）仍可正常点赞/取消赞（正向用例）', async () => {
  const db = makeDb({ cats: [{ ...CAT, isInCatStar: true, likeTotal: 5 }], cat_likes: [] });

  const liked = await like({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(liked, { count: 1, likeTotal: 6 });
  assert.equal(catOf(db, 'cat-1').likeTotal, 6);
  assert.equal(db.store.cat_likes.get('u-1_cat-1').count, 1);

  const unliked = await unlike({ db, user: USER, payload: { catId: 'cat-1' } });
  assert.deepEqual(unliked, { count: 0, likeTotal: 5 });
  assert.equal(catOf(db, 'cat-1').likeTotal, 5);
});

test('已软删的猫 → like / unlike 都 NOT_FOUND，且不写点赞、不改 likeTotal', async () => {
  const db = makeDb({ cats: [{ ...CAT, deleted: true, likeTotal: 2 }], cat_likes: [] });
  await assert.rejects(
    () => like({ db, user: USER, payload: { catId: 'cat-1' } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
  );
  await assert.rejects(
    () => unlike({ db, user: USER, payload: { catId: 'cat-1' } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
  );
  assert.equal(catOf(db, 'cat-1').likeTotal, 2);
  assert.equal(db.store.cat_likes.size, 0);
});
