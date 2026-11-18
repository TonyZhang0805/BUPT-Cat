'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { listCats, getCat, listCatOptions } = require('../handlers/cats');
const {
  submitCat,
  updateCat,
  deleteCat,
  reject,
  approve,
} = require('../handlers/cats-admin');

const USER = { _id: 'u1', role: 'user' };
const ADMIN = { _id: 'a1', role: 'admin' };

function cat(id, extra) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    breed: null,
    birthYear: null,
    birthMonth: null,
    intro: '',
    personalityTags: [],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    favoriteTotal: 0,
    likeTotal: 0,
    photos: [],
    coverPhotoId: null,
    createdAt: 100,
    submittedBy: 'u1',
    ...extra,
  };
}

function byId(list) {
  const out = {};
  list.forEach((row) => {
    out[row._id] = row;
  });
  return out;
}

function catsAdded(db) {
  return db.state.adds.filter((row) => row.name === 'cats').map((row) => row.data);
}

// ---------- listCats / getCat ----------

test('listCats：补 breed / isMissing / favoriteTotal / myFavorited / myLikeCount', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', { name: '橘座', breed: 'orange', favoriteTotal: 2, likeTotal: 5, createdAt: 200 }),
      cat('c2', { name: '三花', sex: 'female', createdAt: 100 }),
    ],
    cat_likes: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', count: 2 }],
    cat_favorites: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 1 }],
    cat_relations: [],
  });

  const asUser = await listCats({ db, user: USER, payload: {} });
  const rows = byId(asUser.cats);
  assert.equal(rows.c1.breed, 'orange');
  assert.equal(rows.c1.isMissing, false);
  assert.equal(rows.c1.favoriteTotal, 2);
  assert.equal(rows.c1.myFavorited, true);
  assert.equal(rows.c1.myLikeCount, 2);
  assert.equal(rows.c2.breed, null, '旧数据/未知品种给 null');
  assert.equal(rows.c2.isMissing, false);
  assert.equal(rows.c2.favoriteTotal, 0);
  assert.equal(rows.c2.myFavorited, false);

  const asGuest = await listCats({ db, user: null, payload: {} });
  const guestRows = byId(asGuest.cats);
  assert.equal(guestRows.c1.myFavorited, false);
  assert.equal(guestRows.c1.breed, 'orange');
});

test('getCat：补 myFavorited 与 relations（封面 fileId / 显示类型）', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', { name: '橘座', breed: 'orange', favoriteTotal: 1 }),
      cat('c2', {
        name: '三花',
        sex: 'female',
        coverPhotoId: 'p2',
        photos: [{ photoId: 'p2', fileId: 'cloud://env/x', status: 'approved', createdAt: 1 }],
      }),
    ],
    cat_relations: [{ _id: 'c1_c2', aId: 'c1', bId: 'c2', type: 'mother' }],
    cat_favorites: [{ _id: 'u1_c1', userId: 'u1', catId: 'c1', createdAt: 1 }],
  });

  const out = await getCat({ db, user: USER, payload: { id: 'c1' } });
  assert.equal(out.cat.myFavorited, true);
  assert.equal(out.cat.breed, 'orange');
  assert.equal(out.cat.favoriteTotal, 1);
  assert.deepEqual(out.relations, [
    {
      catId: 'c2',
      name: '三花',
      campus: 'xitucheng',
      sex: 'female',
      breed: null,
      coverFileId: 'cloud://env/x',
      type: 'mother',
    },
  ]);
});

test('getCat：未登录时 myFavorited=false，relations 仍返回', async () => {
  const db = createFakeDb({
    cats: [cat('c1'), cat('c2', { sex: 'female' })],
    cat_relations: [{ _id: 'c1_c2', aId: 'c1', bId: 'c2', type: 'friend' }],
  });
  const out = await getCat({ db, user: null, payload: { id: 'c1' } });
  assert.equal(out.cat.myFavorited, false);
  assert.equal(out.relations.length, 1);
});

// ---------- listCatOptions ----------

test('listCatOptions：只含 approved && !deleted，按 campus 过滤，字段齐全', async () => {
  const db = createFakeDb({
    cats: [
      cat('a', { name: '阿黄' }),
      cat('b', { name: '布偶', sex: 'female', campus: 'shahe', coverPhotoId: 'p', photos: [
        { photoId: 'p', fileId: 'cloud://env/cover', status: 'approved', createdAt: 1 },
      ] }),
      cat('pending', { status: 'pending', name: '待审' }),
      cat('deleted', { deleted: true, name: '已删' }),
      cat('star', { name: '喵星猫', isInCatStar: true }),
      cat('missing', { name: '失踪猫', isMissing: true }),
    ],
  });

  const all = await listCatOptions({ db, payload: {} });
  assert.deepEqual(all.cats.map((row) => row._id).sort(), ['a', 'b', 'missing', 'star']);
  const row = all.cats.filter((item) => item._id === 'b')[0];
  assert.deepEqual(Object.keys(row).sort(), ['_id', 'breed', 'campus', 'coverFileId', 'name', 'sex']);
  assert.equal(row.coverFileId, 'cloud://env/cover');
  assert.equal(row.sex, 'female');

  const shahe = await listCatOptions({ db, payload: { campus: 'shahe' } });
  assert.deepEqual(shahe.cats.map((item) => item._id), ['b']);

  await assert.rejects(
    () => listCatOptions({ db, payload: { campus: 'beijing' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.campusInvalid'
  );
});

// ---------- submitCat ----------

test('submitCat：普通用户可填 breed / isMissing / 关系，服务端写时间戳', async () => {
  const db = createFakeDb({ cats: [cat('t1', { name: '目标猫', campus: 'shahe' })] });
  const out = await submitCat({
    db,
    user: USER,
    payload: {
      name: '新猫',
      campus: 'xitucheng',
      breed: 'lihua',
      isMissing: true,
      isAdopted: true,
      relations: [{ catId: 't1', type: 'friend' }],
    },
  });

  assert.ok(out.cat._id);
  assert.equal(out.cat.breed, 'lihua');
  assert.equal(out.cat.isMissing, true);

  const doc = catsAdded(db)[0];
  assert.equal(doc.breed, 'lihua');
  assert.equal(doc.isMissing, true);
  assert.equal(doc.favoriteTotal, 0);
  assert.equal(doc.status, 'pending');
  assert.equal(typeof doc.missingAt, 'number');
  assert.equal(typeof doc.adoptedAt, 'number');
  assert.equal(doc.neuteredAt, null);
  assert.equal(doc.catStarAt, null);

  const relationRows = db.all('cat_relations');
  assert.equal(relationRows.length, 1);
  assert.equal(relationRows[0].type, 'friend');
  assert.equal(relationRows[0].createdBy, 'u1');
  assert.equal(relationRows[0]._id, `${[doc._id, 't1'].sort().join('_')}`);
});

test('submitCat：非法 breed / 失踪+喵星互斥 / 关系目标未通过 都在写库前被拒', async () => {
  const badBreedDb = createFakeDb({ cats: [] });
  await assert.rejects(
    () => submitCat({ db: badBreedDb, user: USER, payload: { name: '猫', breed: 'unicorn' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.breedInvalid'
  );
  assert.deepEqual(catsAdded(badBreedDb), []);

  const starDb = createFakeDb({ cats: [] });
  await assert.rejects(
    () => submitCat({ db: starDb, user: USER, payload: { name: '猫', isMissing: true, isInCatStar: true } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.missingAndStar'
  );
  assert.deepEqual(catsAdded(starDb), []);

  const targetDb = createFakeDb({ cats: [cat('t1', { status: 'pending' })] });
  await assert.rejects(
    () =>
      submitCat({
        db: targetDb,
        user: USER,
        payload: { name: '猫', relations: [{ catId: 't1', type: 'friend' }] },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.relationTarget'
  );
  assert.deepEqual(catsAdded(targetDb), [], '关系非法时不能先建猫');

  const sexDb = createFakeDb({ cats: [cat('t1', { sex: 'male' })] });
  await assert.rejects(
    () =>
      submitCat({
        db: sexDb,
        user: USER,
        payload: { name: '猫', relations: [{ catId: 't1', type: 'mother' }] },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.relationTypeInvalid'
  );
});

// ---------- updateCat ----------

test('updateCat 管理员：改 isMissing / breed / 关系，并写 missingAt 时间戳', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { name: '旧名' }), cat('t1', { name: '目标猫', campus: 'shahe' })],
  });
  const out = await updateCat({
    db,
    user: ADMIN,
    payload: {
      id: 'c1',
      fields: { name: '新名', isMissing: true, breed: 'mixed' },
      relations: [{ catId: 't1', type: 'friend' }],
    },
  });
  assert.deepEqual(out, { applied: true, pending: false });

  const updated = db.get('cats', 'c1');
  assert.equal(updated.name, '新名');
  assert.equal(updated.isMissing, true);
  assert.equal(updated.breed, 'mixed');
  assert.equal(typeof updated.missingAt, 'number');
  assert.equal(db.all('cat_relations').length, 1);
  assert.equal(db.get('cat_relations', 'c1_t1').type, 'friend');
});

test('updateCat 管理员：取消状态清空时间戳（true→false）', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { isAdopted: true, adoptedAt: 111 })],
  });
  await updateCat({ db, user: ADMIN, payload: { id: 'c1', fields: { isAdopted: false } } });
  const updated = db.get('cats', 'c1');
  assert.equal(updated.isAdopted, false);
  assert.equal(updated.adoptedAt, null);
});

test('updateCat 管理员：失踪与已有喵星互斥 → missingAndStar，且不写库', async () => {
  const db = createFakeDb({ cats: [cat('c1', { isInCatStar: true })] });
  await assert.rejects(
    () => updateCat({ db, user: ADMIN, payload: { id: 'c1', fields: { isMissing: true } } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.missingAndStar'
  );
  assert.equal(db.state.updates.filter((row) => row.name === 'cats').length, 0);
  assert.equal(db.get('cats', 'c1').isMissing, false);
});

test('updateCat 管理员：关系替换是 diff（删除不在新列表的、新增）', async () => {
  const db = createFakeDb({
    cats: [cat('c1'), cat('b'), cat('c', { campus: 'shahe' })],
    cat_relations: [{ _id: 'b_c1', aId: 'b', bId: 'c1', type: 'friend' }],
  });
  await updateCat({
    db,
    user: ADMIN,
    payload: { id: 'c1', fields: {}, relations: [{ catId: 'c', type: 'friend' }] },
  });
  const rows = db.all('cat_relations');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]._id, 'c_c1');
});

test('updateCat 普通用户：一律 FORBIDDEN，且不写猫字段/不改关系（v2.12）', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { submittedBy: 'u1' }), cat('t1')],
    cat_relations: [],
  });
  await assert.rejects(
    () =>
      updateCat({
        db,
        user: USER,
        payload: {
          id: 'c1',
          fields: { name: '用户改名', breed: 'calico', isMissing: true },
          relations: [{ catId: 't1', type: 'friend' }],
        },
      }),
    (e) => e.code === 'FORBIDDEN'
  );
  assert.equal(db.get('cats', 'c1').name, cat('c1').name, '猫字段不能被改');
  assert.deepEqual(db.all('cat_relations'), [], '普通用户不能改关系');
});

// ---------- delete / reject / approve 关系清理 ----------

test('updateCat 管理员：改性别时把 bId 侧关系规范化（M1）', async () => {
  const db = createFakeDb({
    cats: [cat('a', { sex: 'male' }), cat('b', { sex: null, submittedBy: 'u1' })],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'father', createdAt: 1 }],
  });
  await updateCat({ db, user: ADMIN, payload: { id: 'b', fields: { sex: 'female' } } });
  assert.equal(db.get('cat_relations', 'a_b').type, 'mother', 'father → mother');
});

test('updateCat 管理员：对方保存只改简介时，不能改写规范类型（H2）', async () => {
  const db = createFakeDb({
    cats: [cat('a', { sex: 'male' }), cat('b', { sex: null })],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'father', createdAt: 1 }],
  });
  // B 页看到 A 是 son；只改简介，客户端全量回传 relations
  await updateCat({
    db,
    user: ADMIN,
    payload: { id: 'b', fields: { intro: '只改简介', relations: [{ catId: 'a', type: 'son' }] } },
  });
  assert.equal(db.get('cat_relations', 'a_b').type, 'father');
  assert.equal(db.get('cats', 'b').intro, '只改简介');
});

test('deleteCat：删猫时清理两端关系', async () => {
  const db = createFakeDb({
    cats: [cat('a'), cat('b')],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'friend' }],
  });
  const out = await deleteCat({ db, user: ADMIN, payload: { id: 'a' } });
  assert.deepEqual(out, { deleted: true });
  assert.deepEqual(db.all('cat_relations'), []);
});

test('deleteCat：删猫时清理该猫的收藏记录（M4）', async () => {
  const db = createFakeDb({
    cats: [cat('a')],
    cat_favorites: [
      { _id: 'u1_a', userId: 'u1', catId: 'a', createdAt: 1 },
      { _id: 'u2_b', userId: 'u2', catId: 'b', createdAt: 2 },
    ],
  });
  await deleteCat({ db, user: ADMIN, payload: { id: 'a' } });
  assert.deepEqual(db.all('cat_favorites').map((row) => row._id), ['u2_b']);
});

test('submitCat：关系写失败时回滚刚建的猫，不留半成品（M2）', async () => {
  const db = createFakeDb({ cats: [cat('target')] });
  const origCollection = db.collection.bind(db);
  db.collection = (name) => {
    const col = origCollection(name);
    if (name !== 'cat_relations') return col;
    return Object.assign({}, col, {
      async add() {
        throw new Error('relation write failed');
      },
    });
  };
  await assert.rejects(
    () =>
      submitCat({
        db,
        cloud: { getWXContext: () => ({ ENV: 'env-1' }) },
        user: ADMIN,
        payload: {
          name: '关系写失败测试',
          campus: 'xitucheng',
          relations: [{ catId: 'target', type: 'friend' }],
        },
      }),
    /relation write failed/
  );
  assert.equal(db.all('cats').filter((row) => row.name === '关系写失败测试').length, 0, '半成品猫已回滚');
  assert.equal(db.all('cat_relations').length, 0, '本次已写的关系行也要清掉');
});

test('reject：驳回待审新猫时清理提交时预存的关系', async () => {
  const db = createFakeDb({
    cats: [cat('a', { status: 'pending' }), cat('b')],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'friend' }],
  });
  const out = await reject({ db, user: ADMIN, payload: { id: 'a', reason: '信息不全' } });
  assert.deepEqual(out, { rejected: true });
  assert.equal(db.get('cats', 'a').status, 'rejected');
  assert.deepEqual(db.all('cat_relations'), []);
});

test('approve：通过待审猫时保留关系（不误删）', async () => {
  const db = createFakeDb({
    cats: [cat('a', { status: 'pending' }), cat('b')],
    cat_relations: [{ _id: 'a_b', aId: 'a', bId: 'b', type: 'friend' }],
  });
  const out = await approve({ db, user: ADMIN, payload: { id: 'a' } });
  assert.deepEqual(out, { approved: true });
  assert.equal(db.get('cats', 'a').status, 'approved');
  assert.equal(db.all('cat_relations').length, 1);
});

test('approve：同校区已有同名已通过猫时拒绝（CONFLICT err.cat.nameTaken）', async () => {
  const db = createFakeDb({
    cats: [cat('a', { status: 'pending', name: '咪咪' }), cat('b', { name: '咪咪' })],
  });
  await assert.rejects(
    () => approve({ db, user: ADMIN, payload: { id: 'a' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.cat.nameTaken'
  );
  assert.equal(db.get('cats', 'a').status, 'pending', '查重失败不能改状态');
});
