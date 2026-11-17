'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const {
  prepareRelations,
  persistRelations,
  saveRelations,
  relationsForCat,
  relationSummariesForCats,
  removeRelationsForCat,
  readRelationsForCat,
} = require('../lib/relations');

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

test('saveRelations：从 aId 侧写入，type=用户选择，_id=aId_bId', async () => {
  const db = createFakeDb({ cats: [cat('a-cat'), cat('z-cat', { sex: 'female' })] });
  const now = 1700000000000;
  await saveRelations(db, { _id: 'a-cat', sex: 'male' }, [{ catId: 'z-cat', type: 'mother' }], {
    now,
    actorId: 'u1',
  });

  const rows = db.all('cat_relations');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    _id: 'a-cat_z-cat',
    aId: 'a-cat',
    bId: 'z-cat',
    type: 'mother',
    inverseType: 'son',
    createdAt: now,
    updatedAt: now,
    createdBy: 'u1',
  });
});

test('saveRelations：从 bId 侧写入时按当前猫性别反推存储 type', async () => {
  const db = createFakeDb({ cats: [cat('a-cat', { sex: 'male' }), cat('z-cat', { sex: 'female' })] });
  // 当前猫 z-cat（female）选 a-cat 为 father？目标 a-cat 是 male → father 合法。
  // 当前猫在 bId 侧：mother/father → childOf(当前猫性别=female)=daughter
  await saveRelations(db, { _id: 'z-cat', sex: 'female' }, [{ catId: 'a-cat', type: 'father' }], {
    now: 1,
    actorId: 'u1',
  });
  const row = db.get('cat_relations', 'a-cat_z-cat');
  assert.equal(row.type, 'daughter');
  // 存储语义：b(z-cat) 是 a(a-cat) 的 daughter；z-cat 页面读回 father
  const fromZ = await relationsForCat(db, cat('z-cat', { sex: 'female' }));
  assert.deepEqual(fromZ.map((r) => ({ catId: r.catId, type: r.type })), [{ catId: 'a-cat', type: 'father' }]);
});

test('persistRelations：与现有 doc diff（删除不在列表的 / 更新变更的 / 新增）', async () => {
  const now = 500;
  const db = createFakeDb({
    cats: [cat('a'), cat('b'), cat('c'), cat('d')],
    cat_relations: [
      { _id: 'a_b', aId: 'a', bId: 'b', type: 'mother', createdAt: 1, updatedAt: 1, createdBy: 'u0' },
      { _id: 'a_c', aId: 'a', bId: 'c', type: 'friend', createdAt: 2, updatedAt: 2, createdBy: 'u0' },
    ],
  });
  const items = [
    { catId: 'b', type: 'friend' }, // a_b: 变更
    { catId: 'd', type: 'father' }, // a_d: 新增
  ];
  const out = await persistRelations(db, { _id: 'a', sex: 'male' }, items, { now, actorId: 'u1' });

  assert.equal(out.saved, 2);
  const byId = {};
  db.all('cat_relations').forEach((row) => {
    byId[row._id] = row;
  });
  assert.deepEqual(Object.keys(byId).sort(), ['a_b', 'a_d']);
  assert.equal(byId.a_b.type, 'friend', '已有关系被覆盖');
  assert.equal(byId.a_b.updatedAt, now);
  assert.equal(byId.a_d.type, 'father');
  assert.equal(byId.a_d.createdBy, 'u1');
  assert.equal(byId.a_c, undefined, '不在新列表的关系被删除');
});

test('persistRelations：列表为空时清空当前猫的全部关系', async () => {
  const db = createFakeDb({
    cats: [cat('a'), cat('b')],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'friend' }],
  });
  await saveRelations(db, { _id: 'a', sex: 'male' }, [], { now: 1, actorId: 'u1' });
  assert.deepEqual(db.all('cat_relations'), []);
});

test('saveRelations：首次写入自动建集合（ensureCollection）', async () => {
  const db = createFakeDb({ cats: [cat('a'), cat('b')] }, { strictCollections: true });
  await saveRelations(db, { _id: 'a', sex: 'male' }, [{ catId: 'b', type: 'friend' }], {
    now: 1,
    actorId: 'u1',
  });
  assert.deepEqual(db.state.creates, ['cat_relations']);
  assert.equal(db.all('cat_relations').length, 1);
});

test('saveRelations：目标必须 approved && !deleted，否则 relationTarget', async () => {
  for (const target of [
    cat('b', { status: 'pending' }),
    cat('b', { deleted: true }),
  ]) {
    const db = createFakeDb({ cats: [cat('a'), target] });
    await assert.rejects(
      () => saveRelations(db, { _id: 'a', sex: 'male' }, [{ catId: 'b', type: 'friend' }], { actorId: 'u1' }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.relationTarget'
    );
  }
  // 不存在
  const db = createFakeDb({ cats: [cat('a')] });
  await assert.rejects(
    () => prepareRelations(db, 'a', [{ catId: 'ghost', type: 'friend' }]),
    (e) => e.msgKey === 'err.cat.relationTarget'
  );
  // 喵星猫（approved 未删）可以建立关系
  const okDb = createFakeDb({ cats: [cat('a'), cat('b', { isInCatStar: true })] });
  const items = await prepareRelations(okDb, 'a', [{ catId: 'b', type: 'friend' }]);
  assert.equal(items.length, 1);
});

test('saveRelations：类型与目标性别不匹配 → relationTypeInvalid', async () => {
  const db = createFakeDb({ cats: [cat('a'), cat('b', { sex: 'male' })] });
  await assert.rejects(
    () => saveRelations(db, { _id: 'a', sex: 'male' }, [{ catId: 'b', type: 'mother' }], { actorId: 'u1' }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.relationTypeInvalid'
  );
});

test('saveRelations：自环 / 重复 / 超过 20 条都在写库前被拒', async () => {
  const db = createFakeDb({ cats: [cat('a'), cat('b')] });
  const self = (e) => e.msgKey === 'err.cat.relationSelf';
  const dup = (e) => e.msgKey === 'err.cat.relationDuplicate';
  const many = (e) => e.msgKey === 'err.cat.relationTooMany';

  await assert.rejects(
    () => saveRelations(db, { _id: 'a', sex: 'male' }, [{ catId: 'a', type: 'friend' }], {}),
    self
  );
  await assert.rejects(
    () =>
      saveRelations(
        db,
        { _id: 'a', sex: 'male' },
        [
          { catId: 'b', type: 'friend' },
          { catId: 'b', type: 'father' },
        ],
        {}
      ),
    dup
  );
  const list = [{ catId: 'b', type: 'friend' }];
  for (let i = 0; i < 20; i += 1) list.push({ catId: `x${i}`, type: 'friend' });
  await assert.rejects(() => saveRelations(db, { _id: 'a', sex: 'male' }, list, {}), many);

  assert.deepEqual(db.all('cat_relations'), [], '非法入参不能写库');
});

test('relationsForCat：公/母/未知三性别 × 六类型显示类型正确', async () => {
  // 每行：存储 type（b 相对 a）+ a 的性别 → b 页面读到的类型
  const cases = [
    { stored: 'mother', aSex: 'female', expected: 'daughter' },
    { stored: 'mother', aSex: 'male', expected: 'son' },
    { stored: 'mother', aSex: null, expected: 'child' },
    { stored: 'father', aSex: 'female', expected: 'daughter' },
    { stored: 'son', aSex: 'male', expected: 'father' },
    { stored: 'son', aSex: 'female', expected: 'mother' },
    { stored: 'daughter', aSex: null, expected: 'mother' },
    { stored: 'child', aSex: 'male', expected: 'father' },
    { stored: 'friend', aSex: 'female', expected: 'friend' },
  ];
  for (const c of cases) {
    const db = createFakeDb({
      cats: [cat('a', { sex: c.aSex, name: '对方' }), cat('b', { sex: 'female', name: '当前' })],
      cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: c.stored }],
    });
    const out = await relationsForCat(db, cat('b', { sex: 'female', name: '当前' }));
    assert.equal(out.length, 1, `${c.stored}/${c.aSex}`);
    assert.equal(out[0].type, c.expected, `stored=${c.stored} aSex=${c.aSex}`);
  }
});

test('relationsForCat：aId 侧读取直接用 type（六类型）', async () => {
  for (const type of ['friend', 'mother', 'father', 'son', 'daughter', 'child']) {
    const db = createFakeDb({
      cats: [cat('a', { sex: 'male' }), cat('b', { sex: 'female' })],
      cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type }],
    });
    const out = await relationsForCat(db, cat('a', { sex: 'male' }));
    assert.equal(out[0].type, type);
  }
});

test('relationsForCat：过滤未通过/已删除的目标，取封面 fileId，按类型+名字排序', async () => {
  const db = createFakeDb({
    cats: [
      cat('a'),
      cat('b', { name: '布偶', coverPhotoId: 'p2', photos: [
        { photoId: 'p2', fileId: 'cloud://env/x', status: 'approved', createdAt: 2 },
      ] }),
      cat('c', { name: '阿黄', status: 'pending' }),
      cat('d', { name: '已删除', deleted: true }),
      cat('e', { name: '三花', sex: 'female', campus: 'shahe', breed: 'calico' }),
    ],
    cat_relations: [
      { _id: 'a_b', aId: 'a', bId: 'b', type: 'son' },
      { _id: 'a_c', aId: 'a', bId: 'c', type: 'friend' },
      { _id: 'a_d', aId: 'a', bId: 'd', type: 'friend' },
      { _id: 'a_e', aId: 'a', bId: 'e', type: 'daughter' },
    ],
  });
  const out = await relationsForCat(db, cat('a'));
  assert.deepEqual(out.map((r) => r.catId), ['b', 'e'], '按类型顺序 son 在 daughter 之前');
  const byId = {};
  out.forEach((row) => {
    byId[row.catId] = row;
  });
  assert.equal(byId.b.coverFileId, 'cloud://env/x');
  assert.equal(byId.b.name, '布偶');
  assert.equal(byId.b.campus, 'xitucheng');
  assert.equal(byId.e.breed, 'calico');
  assert.equal(byId.e.campus, 'shahe');
  assert.equal(byId.e.sex, 'female');
});

test('relationsForCat：集合不存在时按空处理（不抛错）', async () => {
  const db = createFakeDb({ cats: [cat('a')] }, { strictCollections: true });
  const out = await relationsForCat(db, cat('a'));
  assert.deepEqual(out, []);
});

test('relationSummariesForCats：双边 type/name 摘要（AI 快照用）', async () => {
  const db = createFakeDb({
    cats: [cat('a', { name: '小白', sex: 'female' }), cat('b', { name: '小黑', sex: 'male' })],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'mother' }],
  });
  const summary = await relationSummariesForCats(db, [cat('a', { name: '小白', sex: 'female' }), cat('b', { name: '小黑', sex: 'male' })]);
  assert.deepEqual(summary.get('a'), [{ type: 'mother', name: '小黑' }]);
  assert.deepEqual(summary.get('b'), [{ type: 'daughter', name: '小白' }]);
});

test('removeRelationsForCat：两端关系都清掉', async () => {
  const db = createFakeDb({
    cats: [cat('a'), cat('b'), cat('c')],
    cat_relations: [
      { _id: 'a_b', aId: 'a', bId: 'b', type: 'friend' },
      { _id: 'a_c', aId: 'a', bId: 'c', type: 'friend' },
    ],
  });
  await removeRelationsForCat(db, 'a');
  assert.deepEqual(db.all('cat_relations'), []);

  // 集合不存在时不抛错
  const empty = createFakeDb({ cats: [cat('a')] }, { strictCollections: true });
  assert.equal(await removeRelationsForCat(empty, 'a'), 0);
});

test('readRelationsForCat：去重合并 aId/bId 两侧查询', async () => {
  const db = createFakeDb({
    cats: [cat('a'), cat('b')],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'friend' }],
  });
  const rows = await readRelationsForCat(db, 'a');
  assert.equal(rows.length, 1);
});
