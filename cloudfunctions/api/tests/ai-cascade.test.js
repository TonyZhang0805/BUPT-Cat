'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { deleteAccount } = require('../handlers/account');

// R8：注销必须级联删除该用户的 ai_sessions/ai_messages/ai_cache/ai_usage，
// 且不能误删其他用户的数据。
function seed() {
  return createFakeDb({
    users: [
      { _id: 'u1', role: 'user', sessionToken: 't1' },
      { _id: 'u2', role: 'user', sessionToken: 't2' },
    ],
    cats: [],
    comments: [],
    cat_likes: [],
    cat_favorites: [],
    ai_sessions: [
      { _id: 'u1_s1', userId: 'u1', title: 'A' },
      { _id: 'u2_s1', userId: 'u2', title: 'B' },
    ],
    ai_messages: [
      { _id: 'u1_m1', userId: 'u1', sessionId: 'u1_s1', role: 'user', content: 'hi' },
      { _id: 'u2_m1', userId: 'u2', sessionId: 'u2_s1', role: 'user', content: 'hi' },
    ],
    ai_cache: [
      { _id: 'c1', userId: 'u1', createdAt: 1 },
      { _id: 'c2', userId: 'u2', createdAt: 1 },
    ],
    ai_usage: [
      { _id: 'm:u1:2026-11-19-00-00', userId: 'u1', count: 1 },
      { _id: 'm:u2:2026-11-19-00-00', userId: 'u2', count: 1 },
    ],
  });
}

test('deleteAccount 级联清理本人 AI 数据，保留他人数据', async () => {
  const db = seed();
  const user = { _id: 'u1', role: 'user' };
  const res = await deleteAccount({ db, cloud: {}, user });

  assert.strictEqual(res.deleted, true);
  assert.deepStrictEqual(res.cleaned.ai, {
    ai_messages: 1,
    ai_sessions: 1,
    ai_cache: 1,
    ai_usage: 1,
  });
  assert.deepStrictEqual(db.all('ai_sessions').map((x) => x._id), ['u2_s1']);
  assert.deepStrictEqual(db.all('ai_messages').map((x) => x._id), ['u2_m1']);
  assert.deepStrictEqual(db.all('ai_cache').map((x) => x._id), ['c2']);
  assert.deepStrictEqual(db.all('ai_usage').map((x) => x._id).sort(), ['m:u2:2026-11-19-00-00', 'tombstone:u1']);
  const tombstone = db.get('ai_usage', 'tombstone:u1');
  assert.ok(tombstone, '注销后应保留短 TTL tombstone，供在途 AI 流检查');
  assert.ok(tombstone.expiresAt > Date.now());
});

test('deleteAccount 在 ai_* 集合不存在时不阻塞注销', async () => {
  const db = createFakeDb({
    users: [{ _id: 'u1', role: 'user' }],
    cats: [],
    comments: [],
    cat_likes: [],
    cat_favorites: [],
  });
  const res = await deleteAccount({ db, cloud: {}, user: { _id: 'u1', role: 'user' } });
  assert.strictEqual(res.deleted, true);
  assert.deepStrictEqual(res.cleaned.ai, {
    ai_messages: 0,
    ai_sessions: 0,
    ai_cache: 0,
    ai_usage: 0,
  });
  assert.strictEqual(db.get('users', 'u1'), null);
});

test('deleteAccount 仍拒绝删除 owner', async () => {
  const db = seed();
  await assert.rejects(
    () => deleteAccount({ db, cloud: {}, user: { _id: 'u1', role: 'owner' } }),
    (e) => e.code === 'FORBIDDEN'
  );
});


test('deleteAccount 在 strict 模式缺少 ai_* 集合时仍可注销（仅缺失按 0）', async () => {
  const db = createFakeDb(
    {
      users: [{ _id: 'u1', role: 'user' }],
      cats: [],
      comments: [],
      cat_likes: [],
      cat_favorites: [],
    },
    { strictCollections: true }
  );
  const res = await deleteAccount({ db, cloud: {}, user: { _id: 'u1', role: 'user' } });
  assert.strictEqual(res.deleted, true);
  assert.deepStrictEqual(res.cleaned.ai, {
    ai_messages: 0,
    ai_sessions: 0,
    ai_cache: 0,
    ai_usage: 0,
  });
});
