'use strict';

// v2.13.3 服务端审计修复回归（F1/F2/F3/F4/F5/F6/F7/F9/F10/F12）：
// - 删除云文件前必须确认已无猫照片引用（防止他人 fileId 被登记后删掉）
// - updateMySubmission 照片版本 CAS / keepPhotoIds 校验 / 历史多照片收敛 / 封面只指已通过照片
// - replaceMyPendingPhoto 旧文件清理、投影返回、已审核错误码
// - deleteMySubmission 幂等；listMySubmissions/listPending 分页取全量
const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { deleteCloudFiles } = require('../lib/cloud-files');
const {
  updateMySubmission,
  getMySubmission,
  deleteMySubmission,
  replaceMyPendingPhoto,
  listMySubmissions,
  listPending,
  approve,
} = require('../handlers/cats-admin');

const FILE_OLD = 'cloud://env-1.bucket/cats/old.jpg';
const FILE_OTHER = 'cloud://env-1.bucket/cats/other.jpg';
const FILE_NEW = 'cloud://env-1.bucket/cats/new.jpg';
const FILE_VICTIM = 'cloud://env-1.bucket/cats/victim.jpg';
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

function photo(photoId, fileId, extra) {
  return Object.assign(
    {
      photoId,
      fileId,
      uploaderId: 'u1',
      uploaderNickname: '用户一',
      status: 'pending',
      takenMonth: '2026-11',
      createdAt: 120,
    },
    extra || {}
  );
}

// ---------- F1：删除云文件前的引用校验 ----------

test('F1：被其它猫引用的文件绝不删除（攻击者登记他人 fileId 后撤回提交）', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c-victim', {
        status: 'approved',
        submittedBy: 'u2',
        photos: [photo('pv', FILE_VICTIM, { status: 'approved', uploaderId: 'u2' })],
      }),
      // 攻击者把自己的待审提交照片 fileId 填成受害者的文件
      cat('c-attack', { photos: [photo('pa', FILE_VICTIM)] }),
    ],
  });
  const out = await deleteMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c-attack' },
  });
  assert.equal(out.deleted, true);
  assert.equal(db.get('cats', 'c-attack'), null);
  assert.equal(db.get('cats', 'c-victim').photos.length, 1, '受害猫的照片记录不能被影响');
  assert.deepEqual(deleted, [], '仍被引用的文件不能删');
});

test('F1：编辑提交删掉「借来的」他人 fileId 时同样跳过删除', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c-victim', {
        status: 'approved',
        submittedBy: 'u2',
        photos: [photo('pv', FILE_VICTIM, { status: 'approved', uploaderId: 'u2' })],
      }),
      cat('c-attack', { photos: [photo('pa', FILE_VICTIM)] }),
    ],
  });
  await updateMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c-attack', fields: { name: '改名' }, keepPhotoIds: [] },
  });
  assert.equal(db.get('c-attack') === undefined, false);
  assert.deepEqual(deleted, []);
});

test('F1：没有猫引用的文件正常清理；软删文档的引用不阻止清理', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c1', { photos: [photo('p1', FILE_OLD)] }),
      cat('c2', {
        status: 'approved',
        deleted: true,
        photos: [photo('p2', FILE_OTHER, { status: 'approved' })],
      }),
    ],
  });
  // 模拟 c1 的照片已经在数据库里删掉（历史残留文件），c2 已软删
  await db.collection('cats').doc('c1').update({ data: { photos: [] } });
  await deleteCloudFiles(db, makeCloud(deleted), [FILE_OLD, FILE_OTHER]);
  assert.deepEqual(deleted.sort(), [FILE_OLD, FILE_OTHER].sort());
});

test('F1：无法确认引用关系时 fail-closed，不删除任何文件', async () => {
  const deleted = [];
  const brokenDb = {
    collection() {
      throw new Error('db down');
    },
  };
  await deleteCloudFiles(brokenDb, makeCloud(deleted), [FILE_OLD]);
  assert.deepEqual(deleted, []);
});

// ---------- F2 / F10：照片版本 CAS 与 keepPhotoIds 校验 ----------

test('F2：photosVersion 不匹配 → CONFLICT err.photo.stale，且不写库', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })],
  });
  const before = db.get('cats', 'c1');
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud: makeCloud([]),
        user,
        payload: { catId: 'c1', fields: { name: '改名' }, keepPhotoIds: ['p1'], photosVersion: 99 },
      }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.photo.stale'
  );
  assert.equal(db.get('cats', 'c1').name, before.name);
});

test('F2：photosVersion 匹配 / 旧客户端不传 → 正常提交', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { photos: [photo('p1', FILE_OLD)], photosVersion: 4 })],
  });
  const mine = await getMySubmission({ db, user, payload: { catId: 'c1' } });
  assert.equal(mine.photosVersion, 4);

  await updateMySubmission({
    db,
    cloud: makeCloud([]),
    user,
    payload: { catId: 'c1', fields: { name: '新名' }, keepPhotoIds: ['p1'], photosVersion: 4 },
  });
  assert.equal(db.get('cats', 'c1').name, '新名');

  // 旧客户端不传 photosVersion 也不能被误伤（当前体验版兼容）
  await updateMySubmission({
    db,
    cloud: makeCloud([]),
    user,
    payload: { catId: 'c1', fields: { name: '再改' }, keepPhotoIds: ['p1'] },
  });
  assert.equal(db.get('cats', 'c1').name, '再改');
});

test('F2：keepPhotoIds 含未知 id（陈旧页面）→ CONFLICT err.photo.stale', async () => {
  const db = createFakeDb({ cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })] });
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud: makeCloud([]),
        user,
        payload: { catId: 'c1', fields: { name: 'x' }, keepPhotoIds: ['ghost'] },
      }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.photo.stale'
  );
  assert.equal(db.get('cats', 'c1').photos.length, 1);
});

test('F10：keepPhotoIds 传字符串 → VALIDATION err.photo.invalidParams（不再静默保留全部）', async () => {
  const db = createFakeDb({ cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })] });
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud: makeCloud([]),
        user,
        payload: { catId: 'c1', fields: { name: 'x' }, keepPhotoIds: 'p1' },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidParams'
  );
  assert.equal(db.get('cats', 'c1').photos.length, 1);
});

// ---------- F3 / F12：历史多照片收敛 + 封面语义 ----------

test('F3/F12：历史 2 张照片重新提交 → 收敛为 1 张（优先封面）、多余文件清理、封面为 null', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c1', {
        photos: [photo('p1', FILE_OLD), photo('p2', FILE_OTHER)],
        coverPhotoId: 'p1',
      }),
    ],
  });
  await updateMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1', fields: { name: '收敛' }, keepPhotoIds: ['p1', 'p2'] },
  });
  const saved = db.get('cats', 'c1');
  assert.deepEqual(saved.photos.map((p) => p.photoId), ['p1']);
  assert.equal(saved.coverPhotoId, null, '待审照片不能当封面（与 submitCat 一致）');
  assert.deepEqual(deleted, [FILE_OTHER], '被收敛掉的照片文件要清理');
});

test('F12：待审提交通过后补封面；之前 coverPhotoId 为 null', async () => {
  const db = createFakeDb({
    cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })],
  });
  await approve({ db, user: owner, payload: { id: 'c1' } });
  const saved = db.get('cats', 'c1');
  assert.equal(saved.status, 'approved');
  assert.equal(saved.coverPhotoId, 'p1', '审核通过后封面指向已通过照片');
});

// ---------- F4 / F6 / F7：替换待审照片 ----------

test('F4/F6：replaceMyPendingPhoto 成功后清理旧文件，返回投影字段（不含 uploaderId）', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [photo('p1', FILE_OLD, { status: 'pending' })],
      }),
    ],
  });
  const out = await replaceMyPendingPhoto({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1', photoId: 'p1', fileId: FILE_NEW, size: 1000, takenMonth: '2026-11' },
  });
  assert.equal(out.photo.fileId, FILE_NEW);
  assert.equal('uploaderId' in out.photo, false, '不能把数据库原始照片对象透给客户端');
  assert.deepEqual(deleted, [FILE_OLD], '被替换的旧文件要清理');
});

test('F7：照片已审核时替换 → CONFLICT err.photo.alreadyReviewed（不再误报 FORBIDDEN）', async () => {
  const db = createFakeDb({
    cats: [
      cat('c1', {
        status: 'approved',
        photos: [photo('p1', FILE_OLD, { status: 'approved' })],
      }),
    ],
  });
  await assert.rejects(
    () =>
      replaceMyPendingPhoto({
        db,
        cloud: makeCloud([]),
        user,
        payload: { catId: 'c1', photoId: 'p1', fileId: FILE_NEW, size: 1000, takenMonth: '2026-11' },
      }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.photo.alreadyReviewed'
  );
});

// ---------- F5：deleteMySubmission 幂等 ----------

test('F5：整条提交删除重试幂等（第二次仍返回成功，不报 NOT_FOUND）', async () => {
  const deleted = [];
  const db = createFakeDb({
    cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })],
  });
  const first = await deleteMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1' },
  });
  const second = await deleteMySubmission({
    db,
    cloud: makeCloud(deleted),
    user,
    payload: { catId: 'c1' },
  });
  assert.deepEqual(first, { deleted: true, type: 'new' });
  assert.deepEqual(second, { deleted: true, type: 'new' });
  assert.deepEqual(deleted, [FILE_OLD]);
});

// ---------- F9：>100 只猫时列表仍取全量 ----------

test('F9：已通过猫 >100 只时，我的提交仍能看到挂在其后的照片提交', async () => {
  const cats = [];
  for (let i = 0; i < 105; i += 1) {
    cats.push(cat(`c${i}`, { status: 'approved', submittedBy: 'u2', createdAt: 1000 + i }));
  }
  cats[104].photos = [photo('p100', FILE_OTHER)];
  const db = createFakeDb({ cats });
  const out = await listMySubmissions({ db, user });
  const photoItem = out.items.find((item) => item.type === 'photo');
  assert.ok(photoItem, '第 105 只猫上的待审照片不能丢');
  assert.equal(photoItem.catId, 'c104');
});

test('F9：待审照片挂在 >100 只猫之后时，审核中心仍能看到', async () => {
  const cats = [];
  for (let i = 0; i < 105; i += 1) {
    cats.push(cat(`c${i}`, { status: 'approved', submittedBy: 'u2', createdAt: 1000 + i }));
  }
  cats[104].photos = [photo('p100', FILE_OTHER)];
  const db = createFakeDb({ cats });
  const out = await listPending({ db, user: owner });
  const photoItems = out.items.filter((item) => item.type === 'photo');
  assert.equal(photoItems.length, 1);
  assert.equal(photoItems[0].photoIds[0], 'p100');
});

// ---------- 补充：照片参数校验 ----------

test('updateMySubmission：photoTakenMonth 非法/未来 → VALIDATION，且不写库', async () => {
  const db = createFakeDb({ cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })] });
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud: makeCloud([]),
        user,
        payload: {
          catId: 'c1',
          fields: { name: 'x' },
          keepPhotoIds: ['p1'],
          replacePhotoId: 'p1',
          photoFileId: FILE_NEW,
          photoSize: 1000,
          photoTakenMonth: '2999-01',
        },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.monthInvalid'
  );
  assert.equal(db.get('cats', 'c1').photos[0].fileId, FILE_OLD);
});

test('updateMySubmission：photosVersion 非数字 → VALIDATION err.photo.invalidParams', async () => {
  const db = createFakeDb({ cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })] });
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud: makeCloud([]),
        user,
        payload: { catId: 'c1', fields: { name: 'x' }, keepPhotoIds: ['p1'], photosVersion: '4' },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidParams'
  );
});
