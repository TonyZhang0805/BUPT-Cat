const test = require('node:test');
const assert = require('node:assert');
const { muteUser } = require('../handlers/comments');

// 极薄假 db：users 集合里放一个普通用户
function fakeDb(target) {
  const updates = [];
  return {
    updates,
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'users' && target && id === target._id) return { data: target };
              throw new Error('not found');
            },
            async update({ data }) {
              updates.push({ collection: name, id, data });
              return { stats: { updated: 1 } };
            },
          };
        },
      };
    },
  };
}

const admin = { _id: 'a1', role: 'admin' };
const owner = { _id: 'o1', role: 'owner' };
const plain = { _id: 'u1', role: 'user' };
const target = { _id: 'u2', role: 'user', nickname: 'B' };

test('普通用户不能禁言他人（FORBIDDEN）', async () => {
  await assert.rejects(
    () => muteUser({ db: fakeDb(target), user: plain, payload: { userId: 'u2', days: 1 } }),
    (e) => e.code === 'FORBIDDEN'
  );
});

test('管理员可以禁言普通用户，写入 mutedUntil', async () => {
  const db = fakeDb(target);
  const out = await muteUser({ db, user: admin, payload: { userId: 'u2', days: 3 } });
  assert.ok(out.mutedUntil > Date.now());
  assert.equal(db.updates.length, 1);
  assert.equal(db.updates[0].data.mutedUntil, out.mutedUntil);
});

test('days=0 表示解禁（mutedUntil 清空）', async () => {
  const db = fakeDb(target);
  const out = await muteUser({ db, user: owner, payload: { userId: 'u2', days: 0 } });
  assert.equal(out.mutedUntil, null);
});

test('管理员不能禁言 owner，也不能禁言另一个 admin', async () => {
  await assert.rejects(
    () => muteUser({ db: fakeDb({ _id: 'o1', role: 'owner' }), user: admin, payload: { userId: 'o1', days: 1 } }),
    (e) => e.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => muteUser({ db: fakeDb({ _id: 'a2', role: 'admin' }), user: admin, payload: { userId: 'a2', days: 1 } }),
    (e) => e.code === 'FORBIDDEN'
  );
});
