const test = require('node:test');
const assert = require('node:assert');
const { seed, reset } = require('../handlers/seed');

function fakeDb({ failOn }) {
  const calls = [];
  const seen = {};
  return {
    calls,
    command: { exists: (v) => ({ __exists: v }) },
    collection(name) {
      return {
        where(where) {
          return {
            async remove() {
              calls.push({ name, where });
              if (failOn === name) throw new Error('empty where not allowed');
              seen[name] = (seen[name] || 0) + 1;
              return { stats: { removed: seen[name] === 1 ? 2 : 0 } };
            },
          };
        },
      };
    },
  };
}

const owner = { _id: 'o1', role: 'owner' };

test('reset：清空 cats / comments / cat_likes / cat_relations / cat_favorites', async () => {
  const db = fakeDb({});
  const out = await reset({ db, user: owner });
  assert.deepEqual(out.removed, { cats: 2, comments: 2, likes: 2, relations: 2, favorites: 2 });
  // 每个集合分页删：第一次删 2 条，第二次删 0 条即停，共 10 次调用
  assert.equal(db.calls.length, 10);
});

test('reset：cat_likes 用非空 where（exists）', async () => {
  const db = fakeDb({});
  await reset({ db, user: owner });
  const likes = db.calls.find((c) => c.name === 'cat_likes');
  assert.deepEqual(likes.where, { catId: { __exists: true } });
  // 所有集合都必须用非空 where（空 where 会被云数据库拒绝）
  for (const call of db.calls) {
    assert.ok(call.where && Object.keys(call.where).length > 0, `${call.name} 用了空 where`);
  }
});

test('reset：cat_likes 清理失败时不整体报错', async () => {
  const db = fakeDb({ failOn: 'cat_likes' });
  const out = await reset({ db, user: owner });
  assert.equal(out.removed.likes, -1);
  assert.equal(out.removed.cats, 2);
});

test('reset：非 owner 抛 FORBIDDEN', async () => {
  await assert.rejects(() => reset({ db: fakeDb({}), user: { _id: 'u1', role: 'user' } }), (e) => e.code === 'FORBIDDEN');
});

// seed() 之前没有单测：一个「变量删了但还在用」的 ReferenceError 只在部署后才被真机发现，
// 这里用最小 fake db 走一遍完整 seed，保证 handler 至少能跑通不抛异常。
function fakeSeedDb() {
  const inserted = [];
  const updates = [];
  return {
    inserted,
    updates,
    command: { exists: (v) => ({ __exists: v }) },
    collection(name) {
      return {
        where() {
          return {
            async remove() {
              return { stats: { removed: 0 } };
            },
          };
        },
        async add({ data }) {
          inserted.push({ name, data });
          return { _id: data._id };
        },
        doc(id) {
          return {
            async update({ data }) {
              updates.push({ name, id, data });
              return { stats: { updated: 1 } };
            },
          };
        },
      };
    },
  };
}

test('seed：完整跑通，重建 10 只猫 + 25 条评论，且不再写 placeholderFileId', async () => {
  const db = fakeSeedDb();
  const out = await seed({ db, user: owner });
  assert.equal(out.cats, 10);
  assert.equal(out.comments, 25);
  assert.equal('placeholderFileId' in out, false);
  const cats = db.inserted.filter((x) => x.name === 'cats').map((x) => x.data);
  assert.equal(cats.length, 10);
  assert.equal(cats.every((c) => Array.isArray(c.photos) && c.photos.length === 0), true);
  assert.equal(cats.every((c) => c.coverPhotoId === null), true);
  const configUpdate = db.updates.filter((x) => x.name === 'config')[0];
  assert.ok(configUpdate, '应写 config.seededAt');
  assert.equal('placeholderFileId' in configUpdate.data, false);
});

test('seed：非 owner 抛 FORBIDDEN', async () => {
  const db = fakeSeedDb();
  await assert.rejects(() => seed({ db, user: { _id: 'u1', role: 'user' } }), /FORBIDDEN|err.owner.only/);
});
