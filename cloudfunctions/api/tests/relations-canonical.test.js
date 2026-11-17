'use strict';

// v2 关系规范类型回归（独立 reviewer 发现）：
// - 对方保存表单时，显示类型回传不能把规范类型改写（H2）
// - 当前猫性别变化时，bId 侧角色要按新性别规范化（M1）
const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { saveRelations, persistRelations, relationsForCat } = require('../lib/relations');

function cat(id, extra) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    breed: null,
    photos: [],
    coverPhotoId: null,
    ...extra,
  };
}

test('未知性别目标显式设为爸爸：从 bId 侧编辑也不会被默认成妈妈（双向角色）', async () => {
  // 让当前猫 A 位于 bId 侧：id 'z-cat' > 目标 B 'a-cat'
  const db = createFakeDb({
    cats: [cat('a-cat', { sex: null, name: 'B' }), cat('z-cat', { sex: 'male', name: 'A' })],
  });
  await saveRelations(db, { _id: 'z-cat', sex: 'male' }, [{ catId: 'a-cat', type: 'father' }], {
    now: 1,
    actorId: 'u1',
  });
  const row = db.get('cat_relations', 'a-cat_z-cat');
  assert.equal(row.type, 'son', 'bId(A) 是 aId(B) 的 son');
  assert.equal(row.inverseType, 'father', 'aId(B) 是 bId(A) 的 father（显式选择，不被默认妈妈覆盖）');

  const fromA = await relationsForCat(db, cat('z-cat', { sex: 'male' }));
  assert.equal(fromA[0].type, 'father', 'A 页面看到 B 是爸爸');
  const fromB = await relationsForCat(db, cat('a-cat', { sex: null }));
  assert.equal(fromB[0].type, 'son', 'B 页面看到 A 是儿子');
});

test('H2：B 保存表单回传显示类型 son，不能把 A 的规范类型 father 改成 mother', async () => {
  // A(male) 是 B(未知性别) 的爸爸：存 father（B 相对 A 的关系是 father）
  const db = createFakeDb({
    cats: [cat('a', { sex: 'male', name: 'A' }), cat('b', { sex: null, name: 'B' })],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'father', createdAt: 1, updatedAt: 1 }],
  });

  // 在 B 的编辑页，B 看到「A 是爸爸」→ 当前视角显示类型是 son；
  // 管理员只改 B 的简介并保存，客户端会全量回传 [{catId:'a',type:'son'}]。
  await saveRelations(db, { _id: 'b', sex: null }, [{ catId: 'a', type: 'son' }], { now: 2, actorId: 'u1' });

  assert.equal(db.get('cat_relations', 'a_b').type, 'father', '规范类型保持 father');
  const fromA = await relationsForCat(db, cat('a', { sex: 'male' }));
  assert.deepEqual(fromA.map((r) => ({ catId: r.catId, type: r.type })), [{ catId: 'b', type: 'father' }]);
  const fromB = await relationsForCat(db, cat('b', { sex: null }));
  assert.deepEqual(fromB.map((r) => ({ catId: r.catId, type: r.type })), [{ catId: 'a', type: 'son' }]);
});

test('H2：用户真的改关系类型时仍然更新规范类型', async () => {
  const db = createFakeDb({
    cats: [cat('a', { sex: 'male' }), cat('b', { sex: null })],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'father', createdAt: 1 }],
  });
  // B 页把 A 从「爸爸」改成「朋友」→ 显示类型 friend，应更新
  await saveRelations(db, { _id: 'b', sex: null }, [{ catId: 'a', type: 'friend' }], { now: 2, actorId: 'u1' });
  assert.equal(db.get('cat_relations', 'a_b').type, 'friend');
});

test('M1：B 的性别 unknown→female，bId 侧 father 规范化为 mother', async () => {
  const db = createFakeDb({
    cats: [cat('a', { sex: 'male' }), cat('b', { sex: null }), cat('c', { sex: 'male' })],
    cat_relations: [
      { _id: 'a_b', aId: 'a', bId: 'b', type: 'father', createdAt: 1 },
      { _id: 'a_c', aId: 'a', bId: 'c', type: 'son', createdAt: 1 },
    ],
  });

  const out = await persistRelations(db, { _id: 'b', sex: 'female' }, null, { now: 3, sexChanged: true });
  assert.equal(out.normalized, 1, '只规范化 b 是 bId 的行');
  assert.equal(db.get('cat_relations', 'a_b').type, 'mother');
  assert.equal(db.get('cat_relations', 'a_c').type, 'son', 'aId 侧描述对方，不应被改');

  const fromA = await relationsForCat(db, cat('a', { sex: 'male' }));
  assert.equal(fromA.find((r) => r.catId === 'b').type, 'mother');
  const fromB = await relationsForCat(db, cat('b', { sex: 'female' }));
  assert.equal(fromB.find((r) => r.catId === 'a').type, 'son', 'B 页看 A 仍是 son（父亲性别由 A 决定）');
});

test('M1：B 的性别 unknown→male，bId 侧 child 规范化为 son', async () => {
  const db = createFakeDb({
    cats: [cat('a', { sex: 'female' }), cat('b', { sex: null })],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'child', createdAt: 1 }],
  });
  await persistRelations(db, { _id: 'b', sex: 'male' }, null, { now: 3, sexChanged: true });
  assert.equal(db.get('cat_relations', 'a_b').type, 'son');
});
