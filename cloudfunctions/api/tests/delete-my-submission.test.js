'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { deleteMySubmission, listPending, listMySubmissions, approve } = require('../handlers/cats-admin');

const FILE_OLD = 'cloud://env-1.bucket/cats/old.jpg';
const FILE_NEW = 'cloud://env-1.bucket/cats/new.jpg';
const user = { _id: 'u1', role: 'user', nickname: '用户一', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '管理员', nicknameSet: true };

function makeCloud(deleted) {
  return {
    getWXContext: () => ({ ENV: 'env-1' }),
    deleteFile: async ({ fileList }) => {
      deleted.push(...fileList);
      return { fileList: [] };
    },
  };
}

function cat(id, extra) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'pending',
    deleted: false,
    submittedBy: 'u1',
    createdAt: 100,
    updatedAt: 100,
    photos: [],
    coverPhotoId: null,
    likeTotal: 0,
    favoriteTotal: 0,
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    sex: 'female',
    breed: null,
    intro: '',
    personalityTags: [],
    location: '',
    pendingEdit: null,
    ...extra,
  };
}

function pendingPhoto(extra) {
  return Object.assign(
    {
      photoId: 'p1',
      fileId: FILE_OLD,
      uploaderId: 'u1',
      uploaderNickname: '用户一',
      status: 'pending',
      takenMonth: '2026-11',
      createdAt: 120,
    },
    extra || {}
  );
}

test('deleteMySubmission：待审新猫整条删除，关系/收藏/照片文件一起清理，审核中心不再出现', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c-pending', {
        name: '待审猫',
        photos: [pendingPhoto()],
        coverPhotoId: 'p1',
      }),
    ],
    cat_relations: [
      { _id: 'r1', aId: 'c-pending', bId: 'c-other', aType: 'friend', bType: 'friend' },
    ],
    cat_favorites: [{ _id: 'f1', userId: 'u1', catId: 'c-pending' }],
  });

  const out = await deleteMySubmission({ db, cloud: makeCloud(deleted), user, payload: { catId: 'c-pending' } });
  assert.deepEqual(out, { deleted: true, type: 'new' });
  assert.equal(db.get('cats', 'c-pending'), null, '整条提交应从 cats 删除');
  assert.equal(db.all('cat_relations').length, 0, '提交时预存的关系一并清理');
  assert.equal(db.all('cat_favorites').length, 0, '收藏一并清理');
  assert.deepEqual(deleted, [FILE_OLD], '待审照片文件尽力清理');

  const pending = await listPending({ db, user: owner });
  assert.equal(pending.items.length, 0, '审核中心不再看到这条提交');
  assert.equal(pending.counts.total, 0);
});

test('deleteMySubmission：被驳回的新猫也可以删除', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [cat('c-rejected', { status: 'rejected', rejectReason: '信息不全' })],
  });
  const out = await deleteMySubmission({ db, cloud: makeCloud(deleted), user, payload: { catId: 'c-rejected' } });
  assert.equal(out.type, 'new');
  assert.equal(db.get('cats', 'c-rejected'), null);
  assert.equal(db.all('cats').length, 0);
});

test('deleteMySubmission：已通过的新猫不能由提交者删除；他人提交不能删；不存在幂等成功', async () => {
  const db = createFakeDb({
    cats: [
      cat('c-approved', { status: 'approved' }),
      cat('c-other', { submittedBy: 'u2' }),
    ],
  });
  await assert.rejects(
    () => deleteMySubmission({ db, user, payload: { catId: 'c-approved' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.cat.notDeletable'
  );
  await assert.rejects(
    () => deleteMySubmission({ db, user, payload: { catId: 'c-other' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  // 重试/已删除：幂等成功，不再报 NOT_FOUND（审计 F5）
  assert.deepEqual(
    await deleteMySubmission({ db, user, payload: { catId: 'missing' } }),
    { deleted: true, type: 'new' }
  );
  assert.equal(db.get('cats', 'c-approved').status, 'approved');
});

test('deleteMySubmission：已通过档案不可删（含历史 pendingEdit 字段也不撤回）', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        pendingEdit: { fields: { name: '新名字' }, editBy: 'u1', editAt: 300 },
      }),
    ],
  });
  await assert.rejects(
    () => deleteMySubmission({ db, cloud: makeCloud([]), user, payload: { catId: 'c1' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.cat.notDeletable'
  );
  const saved = db.get('cats', 'c1');
  assert.equal(saved.status, 'approved', '档案本身保持已通过');
  assert.ok(saved.pendingEdit, '历史 pendingEdit 字段不再参与流程，也不会被这条删除逻辑清空');

  const pending = await listPending({ db, user: owner });
  assert.equal(pending.items.length, 0, '历史 pendingEdit 不再进入审核中心');
  const mine = await listMySubmissions({ db, user });
  assert.equal(mine.items.find((item) => item.type === 'edit'), undefined);
});

test('deleteMySubmission：待审照片删除单张，档案与其它照片不动；封面回退为空', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [
          pendingPhoto({ photoId: 'p1', fileId: FILE_OLD }),
          { ...pendingPhoto({ photoId: 'p2', fileId: FILE_NEW }), status: 'approved' },
        ],
        coverPhotoId: 'p1',
      }),
    ],
  });
  const out = await deleteMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1', photoId: 'p1' },
  });
  assert.deepEqual(out, { deleted: true, type: 'photo', count: 1 });
  const saved = db.get('cats', 'c1');
  assert.deepEqual(saved.photos.map((p) => p.photoId), ['p2']);
  assert.equal(saved.coverPhotoId, 'p2', '封面失效时回退到下一张已通过照片');
  assert.deepEqual(deleted, [FILE_OLD]);

  // 已通过的档案还能正常读（没有把整只猫删掉）
  assert.equal(saved.status, 'approved');
});

test('deleteMySubmission：待审照片归属/状态校验', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [
          pendingPhoto({ photoId: 'p1', uploaderId: 'u2' }),
          { ...pendingPhoto({ photoId: 'p2' }), status: 'approved' },
        ],
      }),
    ],
  });
  await assert.rejects(
    () => deleteMySubmission({ db, user, payload: { catId: 'c1', photoId: 'p1' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => deleteMySubmission({ db, user, payload: { catId: 'c1', photoId: 'p2' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.photo.approvedCannotDelete'
  );
  // 已不存在的 id：幂等成功（count 0），重试/多端删除不再报错（审计）
  assert.deepEqual(
    await deleteMySubmission({ db, user, payload: { catId: 'c1', photoId: 'nope' } }),
    { deleted: true, type: 'photo', count: 0, photoIds: [] }
  );
});

test('listMySubmissions / getMySubmission：下发 canDelete（仅待审/被驳回）', async () => {
  const db = createFakeDb({
    cats: [
      cat('c-pending', { name: '待审猫', createdAt: 300 }),
      cat('c-rejected', { name: '被驳回猫', status: 'rejected', createdAt: 200 }),
      cat('c-approved', { name: '已通过猫', status: 'approved', createdAt: 100 }),
    ],
  });
  const out = await listMySubmissions({ db, user });
  const byName = {};
  out.items.forEach((item) => {
    byName[item.catName] = item.canDelete;
  });
  assert.equal(byName['待审猫'], true);
  assert.equal(byName['被驳回猫'], true);
  assert.equal(byName['已通过猫'], false);
});

test('deleteMySubmission：已驳回照片可删；支持 photoIds 批量删除（整组删除 = 所有未通过照片）', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [
          { ...pendingPhoto({ photoId: 'p1', fileId: FILE_OLD }), status: 'rejected' },
          { ...pendingPhoto({ photoId: 'p2', fileId: FILE_NEW }), status: 'rejected' },
          { ...pendingPhoto({ photoId: 'p3', fileId: FILE_OLD }), status: 'pending' },
        ],
      }),
    ],
  });
  const out = await deleteMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1', photoIds: ['p1', 'p2', 'p3'] },
  });
  assert.deepEqual(out, { deleted: true, type: 'photo', count: 3 });
  assert.equal(db.get('cats', 'c1').photos.length, 0);
  assert.deepEqual(deleted, [FILE_OLD, FILE_NEW], '被删照片文件尽力清理（同一 fileId 只删一次）');
});

test('deleteMySubmission：photoIds 里混入已通过照片 → 整批拒绝，不能部分删除', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [
          { ...pendingPhoto({ photoId: 'p1' }), status: 'approved' },
          { ...pendingPhoto({ photoId: 'p2' }), status: 'pending' },
        ],
      }),
    ],
  });
  await assert.rejects(
    () => deleteMySubmission({ db, user, payload: { catId: 'c1', photoIds: ['p1', 'p2'] } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.photo.approvedCannotDelete'
  );
  assert.deepEqual(db.get('cats', 'c1').photos.map((p) => p.photoId), ['p1', 'p2'], '校验失败不能部分删除');
});

test('deleteMySubmission：待审新猫的照片不能用 photoIds 单删（随整条提交管理）', async () => {
  const db = createFakeDb({
    cats: [cat('c-pending', { photos: [pendingPhoto({ photoId: 'p1' })] })],
  });
  await assert.rejects(
    () => deleteMySubmission({ db, user, payload: { catId: 'c-pending', photoIds: ['p1'] } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.photoInPendingCat'
  );
  assert.equal(db.get('cats', 'c-pending').photos.length, 1);
});

test('deleteMySubmission：photoIds 混入已删除的 id 时跳过（重试幂等），剩下的照删', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [pendingPhoto({ photoId: 'p1' }), pendingPhoto({ photoId: 'p2', fileId: FILE_NEW })],
        coverPhotoId: 'p1',
      }),
    ],
  });
  const out = await deleteMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1', photoIds: ['gone', 'p1'] },
  });
  assert.deepEqual(out, { deleted: true, type: 'photo', count: 1 });
  assert.deepEqual(db.get('cats', 'c1').photos.map((p) => p.photoId), ['p2']);
  assert.deepEqual(deleted, [FILE_OLD]);
});

test('deleteMySubmission 与 approve 并发：已通过档案绝不能被提交者物理删除', async () => {
  for (let i = 0; i < 5; i += 1) {
    const db = createFakeDb(
      { cats: [cat('c1')] },
      { latency: { get: 2, update: 2, remove: 2 } }
    );
    const results = await Promise.allSettled([
      approve({ db, user: owner, payload: { id: 'c1' } }),
      deleteMySubmission({ db, cloud: makeCloud([]), user, payload: { catId: 'c1' } }),
    ]);
    const approvedOk = results[0].status === 'fulfilled';
    const saved = db.get('cats', 'c1');
    if (approvedOk) {
      assert.ok(saved, 'approve 报成功后猫必须还在');
      assert.equal(saved.status, 'approved');
      assert.equal(saved.deleted, false);
    } else {
      assert.ok(!saved || saved.deleted, 'delete 成功后猫应已删除');
    }
  }
});
