'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const {
  listMySubmissions,
  getMySubmission,
  updateMySubmission,
  replaceMyPendingPhoto,
  listPending,
} = require('../handlers/cats-admin');

const FILE_OLD = 'cloud://env-1.bucket/cats/old.jpg';
const FILE_NEW = 'cloud://env-1.bucket/cats/new.jpg';
const cloud = { getWXContext: () => ({ ENV: 'env-1' }) };
const user = { _id: 'u1', role: 'user', nickname: '用户一', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '管理员', nicknameSet: true };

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

test('listMySubmissions：items 覆盖新猫 / 待审照片，cats 保持兼容（v2.12 无待审编辑）', async () => {
  const db = createFakeDb({
    users: [
      { _id: 'u1', nickname: '用户一', username: 'u1' },
      { _id: 'u2', nickname: '用户二', username: 'u2' },
    ],
    cats: [
      cat('c-pending', { name: '待审猫', createdAt: 300 }),
      cat('c-approved', { name: '已通过猫', status: 'approved', createdAt: 200 }),
      cat('c-other', {
        name: '别人的猫',
        status: 'approved',
        submittedBy: 'u2',
        createdAt: 50,
        photos: [pendingPhoto({ photoId: 'p-other', fileId: FILE_NEW, uploaderId: 'u1' })],
      }),
      cat('c-rejected', { name: '被驳回猫', status: 'rejected', rejectReason: '信息不全', createdAt: 10 }),
    ],
  });

  const out = await listMySubmissions({ db, user });
  assert.equal(out.cats.length, 3, 'cats 兼容返回本人 3 只猫');
  const types = out.items.map((item) => [item.type, item.catName, item.status]);
  assert.deepEqual(types, [
    ['new', '待审猫', 'pending'],
    ['new', '已通过猫', 'approved'],
    ['photo', '别人的猫', 'pending'],
    ['new', '被驳回猫', 'rejected'],
  ]);
  assert.equal(out.items.find((item) => item.type === 'edit'), undefined, '不再有待审编辑条目');
  const photoItem = out.items.find((item) => item.type === 'photo');
  assert.equal(photoItem.photoId, 'p-other');
  assert.equal(photoItem.uploaderId, undefined);
  assert.equal(photoItem.takenMonth, '2026-11');
  assert.equal(photoItem.photoCount, 1);
  assert.deepEqual(photoItem.photoIds, ['p-other']);
  assert.deepEqual(photoItem.deletableIds, ['p-other']);
  assert.equal(photoItem.canDelete, true, '没有已通过照片 → 可整组删除');
  assert.equal(photoItem.groupId, 'photo:p-other@c-other', '旧数据单张成组');
  assert.equal(out.items.find((item) => item.catName === '被驳回猫').rejectReason, '信息不全');
});

test('getMySubmission：本人待审新猫可读且 canEdit；他人/待审照片校验归属', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', { name: '我的待审猫' }),
      cat('c2', {
        name: '已通过猫',
        status: 'approved',
        photos: [pendingPhoto({ photoId: 'p1' })],
      }),
    ],
    cat_relations: [],
  });

  const mine = await getMySubmission({ db, user, payload: { catId: 'c1' } });
  assert.equal(mine.type, 'new');
  assert.equal(mine.status, 'pending');
  assert.equal(mine.canEdit, true);
  assert.equal(mine.cat.name, '我的待审猫');
  assert.equal('location' in mine.cat, false);

  const photo = await getMySubmission({ db, user, payload: { catId: 'c2', photoId: 'p1' } });
  assert.equal(photo.type, 'photo');
  assert.equal(photo.canEdit, true);

  await assert.rejects(
    () => getMySubmission({ db, user: { _id: 'u9', role: 'user' }, payload: { catId: 'c1' } }),
    (e) => e.code === 'FORBIDDEN'
  );
});

test('updateMySubmission：复用同一条待审记录；字段/照片变化，status 重新 pending', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', {
        name: '旧名',
        status: 'rejected',
        rejectReason: '信息不全',
        photos: [pendingPhoto({ photoId: 'p1' })],
        coverPhotoId: 'p1',
      }),
    ],
  });

  const out = await updateMySubmission({
    db,
    cloud,
    user,
    payload: {
      catId: 'c1',
      fields: { name: '新名', intro: '新简介', sex: 'male', isNeutered: true, isInCatStar: false, isMissing: false },
      keepPhotoIds: ['p1'],
      replacePhotoId: 'p1',
      photoFileId: FILE_NEW,
      photoSize: 1000,
      photoTakenMonth: '2025-03',
    },
  });
  assert.equal(out.submitted, true);

  const saved = db.get('cats', 'c1');
  assert.equal(saved.name, '新名');
  assert.equal(saved.intro, '新简介');
  assert.equal(saved.sex, 'male');
  assert.equal(saved.status, 'pending');
  assert.equal(saved.rejectReason, null);
  assert.equal(saved.photos.length, 1);
  assert.equal(saved.photos[0].photoId, 'p1', '替换保持原 photoId');
  assert.equal(saved.photos[0].fileId, FILE_NEW);
  assert.equal(saved.photos[0].status, 'pending');
  assert.equal(saved.photos[0].takenMonth, '2025-03');
  // 待审照片不能当封面（审计 F12，与 submitCat 一致）；审核通过时再补封面
  assert.equal(saved.coverPhotoId, null);
  assert.equal(db.all('cats').length, 1, '不能新建第二条审核');
});

test('updateMySubmission：保留已有照片；他人投稿/非待审状态拒绝', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { photos: [pendingPhoto({ photoId: 'p1' })] })],
  });
  await updateMySubmission({
    db,
    cloud,
    user,
    payload: { catId: 'c1', fields: { name: '改名' }, keepPhotoIds: ['p1'] },
  });
  assert.equal(db.get('cats', 'c1').photos.length, 1);
  assert.equal(db.get('cats', 'c1').photos[0].photoId, 'p1');

  const other = createFakeDb({ cats: [cat('c2')] });
  await assert.rejects(
    () => updateMySubmission({ db: other, cloud, user: { _id: 'u9', role: 'user' }, payload: { catId: 'c2', fields: { name: 'x' } } }),
    (e) => e.code === 'FORBIDDEN'
  );

  const approved = createFakeDb({ cats: [cat('c3', { status: 'approved' })] });
  await assert.rejects(
    () => updateMySubmission({ db: approved, cloud, user, payload: { catId: 'c3', fields: { name: 'x' } } }),
    (e) => e.code === 'CONFLICT'
  );
});

test('replaceMyPendingPhoto：同 photoId 替换文件与月份；非本人/非待审拒绝', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { status: 'approved', photos: [pendingPhoto({ photoId: 'p1' })] })],
  });
  const out = await replaceMyPendingPhoto({
    db,
    cloud,
    user,
    payload: { catId: 'c1', photoId: 'p1', fileId: FILE_NEW, size: 1000, takenMonth: '2025-03' },
  });
  assert.equal(out.photo.photoId, 'p1');
  assert.equal(out.photo.fileId, FILE_NEW);
  assert.equal(out.photo.takenMonth, '2025-03');
  assert.equal(out.photo.status, 'pending');

  await assert.rejects(
    () =>
      replaceMyPendingPhoto({
        db,
        cloud,
        user: { _id: 'u9', role: 'user' },
        payload: { catId: 'c1', photoId: 'p1', fileId: FILE_NEW },
      }),
    (e) => e.code === 'FORBIDDEN'
  );
});

test('listPending：扁平 items 只有新猫 / 待审照片两类（v2.12）', async () => {
  const db = createFakeDb({
    users: [{ _id: 'u1', nickname: '用户一', username: 'u1' }],
    cats: [
      cat('c1', { name: '待审新猫', status: 'pending' }),
      cat('c3', {
        name: '有照片的猫',
        status: 'approved',
        photos: [pendingPhoto({ photoId: 'p9', uploaderNickname: null, uploaderId: 'u1', takenMonth: '2025-03' })],
      }),
    ],
  });

  const out = await listPending({ db, user: owner });
  assert.equal(out.pendingNew.length, 1);
  assert.equal(out.pendingPhotos.length, 1);
  assert.equal('pendingEdits' in out, false, '不再返回 pendingEdits');
  assert.deepEqual(out.items.map((item) => item.type), ['photo', 'new'], '按提交时间倒序');
  const photoItem = out.items.find((item) => item.type === 'photo');
  assert.equal(photoItem.photoId, 'p9');
  assert.equal(photoItem.takenMonth, '2025-03');
  assert.equal(photoItem.submitterName, '用户一', '照片上传者昵称缺失时用用户表兜底');
});

test('updateMySubmission：原有照片时禁止新增，只能替换或删除（owner 修复）', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { name: '旧名', photos: [pendingPhoto({ photoId: 'p1' })] })],
  });

  // 想追加一张新照片（不带 replacePhotoId）→ VALIDATION，且不能写库
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud,
        user,
        payload: {
          catId: 'c1',
          fields: { name: '改名' },
          keepPhotoIds: ['p1'],
          photoFileId: FILE_NEW,
          photoTakenMonth: '2025-03',
        },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.replaceOnly'
  );
  assert.equal(db.get('cats', 'c1').name, '旧名', '校验失败不能写库');
  assert.equal(db.get('cats', 'c1').photos.length, 1);

  // 删除原照片（keep [] 且无新照片）是允许的
  await updateMySubmission({
    db,
    cloud,
    user,
    payload: { catId: 'c1', fields: { name: '删图后' }, keepPhotoIds: [] },
  });
  assert.equal(db.get('cats', 'c1').photos.length, 0);
});

test('updateMySubmission：原来没有照片时可以正常添加一张', async () => {
  const db = createFakeDb({ cats: [cat('c1', { photos: [] })] });
  await updateMySubmission({
    db,
    cloud,
    user,
    payload: {
      catId: 'c1',
      fields: { name: '无图猫' },
      keepPhotoIds: [],
      photoFileId: FILE_NEW,
      photoSize: 1000,
      photoTakenMonth: '2025-03',
    },
  });
  const saved = db.get('cats', 'c1');
  assert.equal(saved.photos.length, 1);
  assert.equal(saved.photos[0].fileId, FILE_NEW);
});

test('updateMySubmission：先删掉原照片再选图 = 重新添加，不会卡在无法选图（owner 2026-11-17 二次修复）', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { name: '旧名', photos: [pendingPhoto({ photoId: 'p1' })], coverPhotoId: 'p1' })],
  });
  await updateMySubmission({
    db,
    cloud,
    user,
    payload: {
      catId: 'c1',
      fields: { name: '重新交图' },
      keepPhotoIds: [],
      photoFileId: FILE_NEW,
      photoSize: 1000,
      photoTakenMonth: '2025-03',
    },
  });
  const saved = db.get('cats', 'c1');
  assert.equal(saved.photos.length, 1, '删掉旧图后重新添加仍只保留 1 张');
  assert.equal(saved.photos[0].fileId, FILE_NEW);
  assert.equal(saved.photos[0].takenMonth, '2025-03');
  assert.equal(saved.photos[0].status, 'pending');
  assert.equal(saved.coverPhotoId, null, '待审照片不设封面（审计 F12）');
  assert.equal(db.all('cats').length, 1);
});

test('updateMySubmission：保留原图又传新图（replacePhotoId 不是保留项）仍按追加拒绝', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { photos: [pendingPhoto({ photoId: 'p1' })] })],
  });
  // 保留原图 + 新图 = 2 张 → 拒绝
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud,
        user,
        payload: {
          catId: 'c1',
          fields: { name: 'x' },
          keepPhotoIds: ['p1'],
          replacePhotoId: 'p-unknown',
          photoFileId: FILE_NEW,
          photoTakenMonth: '2025-03',
        },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.replaceOnly'
  );
  assert.equal(db.get('cats', 'c1').photos.length, 1);
  assert.equal(db.get('cats', 'c1').photos[0].fileId, FILE_OLD);
});

test('历史遗留 pendingEdit 不再进入审核中心/我的提交，也不再返回编辑摘要（v2.12）', async () => {
  const db = createFakeDb({
    cats: [
      cat('c-legacy', {
        name: '旧数据猫',
        status: 'approved',
        submittedBy: 'u1',
        createdAt: 100,
        pendingEdit: { fields: { name: '旧待审改名' }, editBy: 'u1', editAt: 300 },
      }),
    ],
  });

  const adminOut = await listPending({ db, user: owner });
  assert.deepEqual(adminOut.items, [], '历史 pendingEdit 不再出现在审核中心');
  assert.deepEqual(adminOut.counts, { newCats: 0, photos: 0, total: 0 }, '也不计入待审计数');

  const mine = await listMySubmissions({ db, user });
  assert.equal(mine.items.find((item) => item.type === 'edit'), undefined);

  const detail = await getMySubmission({ db, user, payload: { catId: 'c-legacy' } });
  assert.equal(detail.type, 'new');
  assert.equal(detail.canEdit, false, '已通过档案不可编辑');
  assert.equal('pendingEdit' in detail, false);
});

test('listMySubmissions：items 带 submitterId / submitterName（搜索提交人可用）', async () => {
  const db = createFakeDb({ cats: [cat('c1')] });
  const out = await listMySubmissions({ db, user });
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].submitterId, 'u1');
  assert.equal(out.items[0].submitterName, '用户一');
});

test('updateMySubmission：关系校验失败时猫字段不落库（不做部分写入）', async () => {
  const db = createFakeDb({ cats: [cat('c1', { name: '旧名', status: 'rejected' })] });
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud,
        user,
        payload: {
          catId: 'c1',
          fields: { name: '新名' },
          relations: [{ catId: 'missing-cat', type: 'friend' }],
        },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.relationTarget'
  );
  const saved = db.get('cats', 'c1');
  assert.equal(saved.name, '旧名', '关系失败时名字不能被改掉');
  assert.equal(saved.status, 'rejected', '关系失败时状态不能变成 pending');
});
