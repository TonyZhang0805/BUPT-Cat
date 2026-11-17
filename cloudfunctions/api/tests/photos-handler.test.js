const test = require('node:test');
const assert = require('node:assert');
const { uploadPhoto } = require('../handlers/photos');

// 极薄假 db：cats 单文档 get/update + config/app 单文档 get
function makeDb({ cat, config = null } = {}) {
  const state = { cat: { ...cat }, config: config ? { ...config } : null, writes: [] };
  return {
    state,
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'cats' && id === state.cat._id) return { data: state.cat };
              if (name === 'config' && id === 'app' && state.config) return { data: state.config };
              throw new Error('not found');
            },
            async update({ data }) {
              state.writes.push({ collection: name, id, data });
              Object.assign(state.cat, data);
              return { stats: { updated: 1 } };
            },
          };
        },
      };
    },
  };
}

const cloud = { getWXContext: () => ({ ENV: 'env-1' }) };
const FILE_ID = 'cloud://env-1.bucket/cats/c1/a.jpg';
const approvedPhoto = { photoId: 'p0', fileId: FILE_ID, status: 'approved', createdAt: 1, uploaderId: 'u2' };

function baseCat(extra = {}) {
  return {
    _id: 'c1',
    name: '三花',
    deleted: false,
    status: 'approved',
    photos: [],
    coverPhotoId: null,
    ...extra,
  };
}

const admin = { _id: 'a1', role: 'admin', nickname: '管理员', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '创建者', nicknameSet: true };
const user = { _id: 'u1', role: 'user', nickname: '用户', nicknameSet: true };
const reviewOn = { photoReviewRequired: true };

test('uploadPhoto：管理员上传照片直接 approved（照片审核开关打开时也不需要审核）', async () => {
  const db = makeDb({ cat: baseCat(), config: reviewOn });
  const out = await uploadPhoto({ db, cloud, user: admin, payload: { catId: 'c1', fileId: FILE_ID, size: 1000 } });
  assert.equal(out.status, 'approved');
  assert.equal(db.state.cat.photos[0].status, 'approved');
  assert.equal(db.state.cat.coverPhotoId, db.state.cat.photos[0].photoId, '没有封面时自动设为封面');
});

test('uploadPhoto：创建者（owner）上传同样直接 approved', async () => {
  const db = makeDb({ cat: baseCat({ coverPhotoId: 'p0', photos: [approvedPhoto] }), config: reviewOn });
  const out = await uploadPhoto({ db, cloud, user: owner, payload: { catId: 'c1', fileId: FILE_ID, size: 1000 } });
  assert.equal(out.status, 'approved');
  assert.equal(db.state.cat.coverPhotoId, 'p0', '已有封面不覆盖');
});

test('uploadPhoto：普通用户 + 审核开关打开 → pending，不进封面', async () => {
  const db = makeDb({ cat: baseCat(), config: reviewOn });
  const out = await uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: FILE_ID, size: 1000 } });
  assert.equal(out.status, 'pending');
  assert.equal(db.state.cat.photos[0].status, 'pending');
  assert.equal(db.state.cat.coverPhotoId, null);
});

test('uploadPhoto：普通用户 + 审核开关关闭 → approved', async () => {
  const db = makeDb({ cat: baseCat(), config: { photoReviewRequired: false } });
  const out = await uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: FILE_ID, size: 1000 } });
  assert.equal(out.status, 'approved');
  assert.equal(db.state.cat.photos[0].status, 'approved');
});

test('uploadPhoto：非本环境 fileID 被拒', async () => {
  const db = makeDb({ cat: baseCat(), config: reviewOn });
  await assert.rejects(
    () => uploadPhoto({ db, cloud, user: admin, payload: { catId: 'c1', fileId: 'https://evil/x.jpg' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidFileId'
  );
});

test('uploadPhoto：拍摄月份随照片保存，缺省为本月', async () => {
  const db = makeDb({ cat: baseCat(), config: reviewOn });
  const out = await uploadPhoto({
    db,
    cloud,
    user: admin,
    payload: { catId: 'c1', fileId: FILE_ID, size: 1000, takenMonth: '2001-03' },
  });
  assert.equal(out.photo.takenMonth, '2001-03');
  assert.equal(db.state.cat.photos[0].takenMonth, '2001-03');

  const db2 = makeDb({ cat: baseCat(), config: reviewOn });
  const out2 = await uploadPhoto({ db: db2, cloud, user: admin, payload: { catId: 'c1', fileId: FILE_ID } });
  assert.match(out2.photo.takenMonth, /^\d{4}-(0[1-9]|1[0-2])$/);
});

test('uploadPhoto：非法 / 未来拍摄月份 → VALIDATION err.photo.monthInvalid', async () => {
  for (const month of ['2026-13', '2026-1', '2999-01', 'abc']) {
    const db = makeDb({ cat: baseCat(), config: reviewOn });
    await assert.rejects(
      () => uploadPhoto({ db, cloud, user: admin, payload: { catId: 'c1', fileId: FILE_ID, takenMonth: month } }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.monthInvalid'
    );
    assert.equal(db.state.cat.photos.length, 0, '校验失败不能落库');
  }
});
