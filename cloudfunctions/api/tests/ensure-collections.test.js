'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { COLLECTIONS, V2_COLLECTIONS } = require('../lib/bootstrap');
const { ensureCollections } = require('../handlers/maintenance');
const { ensureCollections: libEnsureCollections } = require('../lib/bootstrap');

const owner = { _id: 'o1', role: 'owner' };

test('ensureCollections：空库建出全部 v2 新集合（老集合不重复 create）', async () => {
  const db = createFakeDb({}, { strictCollections: true });
  const out = await ensureCollections({ db, user: owner });
  assert.deepEqual(out.created.sort(), [...V2_COLLECTIONS].sort());
  assert.deepEqual(out.existed, []);
  for (const name of V2_COLLECTIONS) assert.ok(db.collections.has(name), `缺少 ${name}`);
});

test('ensureCollections：只建缺失集合，已存在的归入 existed（幂等）', async () => {
  const db = createFakeDb(
    { users: [], cats: [], cat_likes: [], comments: [], config: [] },
    { strictCollections: true }
  );
  const first = await ensureCollections({ db, user: owner });
  assert.deepEqual(first.created.sort(), ['cat_favorites', 'cat_relations']);
  assert.deepEqual(first.existed, []);

  const second = await ensureCollections({ db, user: owner });
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.existed.sort(), [...V2_COLLECTIONS].sort());
});

test('ensureCollections：只允许 owner（admin / 普通用户都 FORBIDDEN）', async () => {
  for (const user of [{ _id: 'a1', role: 'admin' }, { _id: 'u1', role: 'user' }, null]) {
    const db = createFakeDb({});
    await assert.rejects(
      () => ensureCollections({ db, user }),
      (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.owner.only'
    );
    assert.deepEqual(db.state.creates, [], '无权时不能建集合');
  }
});

test('ensureCollections lib：已存在错误被忽略，其它错误向上抛', async () => {
  const calls = [];
  const db = {
    async createCollection(name) {
      calls.push(name);
      if (name === 'cat_favorites') {
        const e = new Error('collection already exists');
        e.errCode = -502005;
        throw e;
      }
      throw new Error('permission denied');
    },
  };
  await assert.rejects(() => libEnsureCollections(db), /permission denied/);
  assert.deepEqual(calls, ['cat_favorites', 'cat_relations']);
});

test('ensureCollections：db 不支持 createCollection 时不崩（本地/老 fake）', async () => {
  const db = { collection() {} };
  const out = await libEnsureCollections(db);
  assert.deepEqual(out.created, []);
  assert.deepEqual(out.existed.sort(), [...V2_COLLECTIONS].sort());
});
