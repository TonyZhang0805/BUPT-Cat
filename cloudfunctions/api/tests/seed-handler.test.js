const test = require('node:test');
const assert = require('node:assert');
const { reset } = require('../handlers/seed');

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

test('reset：清空 cats / comments / cat_likes', async () => {
  const db = fakeDb({});
  const out = await reset({ db, user: owner });
  assert.deepEqual(out.removed, { cats: 2, comments: 2, likes: 2 });
  // 每个集合分页删：第一次删 2 条，第二次删 0 条即停，共 6 次调用
  assert.equal(db.calls.length, 6);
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
