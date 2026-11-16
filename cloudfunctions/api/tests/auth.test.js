const test = require('node:test');
const assert = require('node:assert');
const { requireUser } = require('../lib/auth');

// 极薄的假 db：只实现 requireUser 用到的链式调用，避免把真实 SDK 拖进单测
function fakeDb(users) {
  return {
    collection(name) {
      const rows = name === 'users' ? users : [];
      return {
        where() {
          return {
            limit() {
              return { get: async () => ({ data: rows }) };
            },
          };
        },
      };
    },
  };
}

const user = { _id: 'u1', openid: 'openid1', nickname: '铲屎官_0001', role: 'user', mutedUntil: null };

test('空 token 抛 UNAUTHORIZED', async () => {
  await assert.rejects(() => requireUser(fakeDb([user]), ''), (e) => e.code === 'UNAUTHORIZED');
});

test('token 查不到用户抛 UNAUTHORIZED', async () => {
  await assert.rejects(() => requireUser(fakeDb([]), 'bad-token'), (e) => e.code === 'UNAUTHORIZED');
});

test('有效 token 返回用户对象', async () => {
  const out = await requireUser(fakeDb([user]), 'good-token');
  assert.equal(out._id, 'u1');
  assert.equal(out.role, 'user');
});

test('被禁言的用户默认仍返回（禁言判定在业务侧，不在这里）', async () => {
  const muted = { ...user, mutedUntil: Date.now() + 100000 };
  const out = await requireUser(fakeDb([muted]), 'good-token');
  assert.equal(out._id, 'u1');
});
