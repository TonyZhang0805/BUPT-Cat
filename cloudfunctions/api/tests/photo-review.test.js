const test = require('node:test');
const assert = require('node:assert');
const {
  submitCat,
  listPending,
  countPending,
  approve,
  approvePhoto,
  rejectPhoto,
} = require('../handlers/cats-admin');

// 内存假 db：够用即可（doc.get/update、where().orderBy().limit().get()、add）
function makeDb(cats) {
  const state = cats.map((c) => ({ ...c }));
  const writes = [];
  function matches(doc, where) {
    return Object.keys(where).every((k) => doc[k] === where[k]);
  }
  return {
    state,
    writes,
    command: { set: (v) => ({ __set: v }) },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              const found = state.filter((x) => x._id === id)[0];
              if (!found) throw new Error('not found');
              return { data: found };
            },
            async update({ data }) {
              writes.push({ id, data });
              const found = state.filter((x) => x._id === id)[0];
              if (found) Object.assign(found, data);
              return { stats: { updated: 1 } };
            },
          };
        },
        where(where) {
          const rows = () => state.filter((c) => matches(c, where));
          const chain = {
            orderBy() {
              return chain;
            },
            limit() {
              return { get: async () => ({ data: rows() }) };
            },
            get: async () => ({ data: rows() }),
          };
          return chain;
        },
        async add({ data }) {
          state.push({ ...data, _id: `new-${state.length}` });
          return { _id: `new-${state.length - 1}` };
        },
      };
    },
  };
}

const owner = { _id: 'o1', role: 'owner', nickname: 'owner', nicknameSet: true };
const user = { _id: 'u1', role: 'user', nickname: 'B', nicknameSet: true };
const cloud = { getWXContext: () => ({ ENV: 'env-1' }) };
const FILE_ID = 'cloud://env-1.1234/cats/pending/a.jpg';

function pendingPhoto(extra = {}) {
  return {
    photoId: 'ph1',
    fileId: FILE_ID,
    uploaderId: 'u1',
    uploaderNickname: 'B',
    status: 'pending',
    createdAt: 5,
    ...extra,
  };
}

test('submitCat：普通用户提交可选填一张照片，照片随档案待审', async () => {
  const db = makeDb([]);
  await submitCat({
    db,
    cloud,
    user,
    payload: { name: '带图猫', campus: 'xitucheng', photoFileId: FILE_ID, photoSize: 400000 },
  });
  const added = db.state[0];
  assert.equal(added.photos.length, 1);
  assert.equal(added.photos[0].fileId, FILE_ID);
  assert.equal(added.photos[0].status, 'pending');
  assert.equal(added.photos[0].uploaderId, 'u1');
  assert.equal(added.coverPhotoId, null);
  assert.equal(added.status, 'pending');
});

test('submitCat：管理员提交带照片立即通过并设为封面', async () => {
  const db = makeDb([]);
  await submitCat({ db, cloud, user: owner, payload: { name: '管理员带图', photoFileId: FILE_ID } });
  const added = db.state[0];
  assert.equal(added.photos[0].status, 'approved');
  assert.equal(added.coverPhotoId, added.photos[0].photoId);
});

test('submitCat：不合法/过大的照片被拒', async () => {
  const db = makeDb([]);
  await assert.rejects(
    () => submitCat({ db, cloud, user, payload: { name: '图不合法', photoFileId: 'https://x/a.jpg' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidFileId'
  );
  await assert.rejects(
    () =>
      submitCat({
        db,
        cloud,
        user,
        payload: { name: '图太大', photoFileId: FILE_ID, photoSize: 6 * 1024 * 1024 },
      }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.tooLarge'
  );
  assert.equal(db.state.length, 0, '校验失败不能落库');
});

test('listPending / countPending：新提交、待审编辑、待审照片三类都统计', async () => {
  const db = makeDb([
    { _id: 'c1', name: '待审新猫', campus: 'xitucheng', status: 'pending', deleted: false, photos: [pendingPhoto()] },
    {
      _id: 'c2',
      name: '待审编辑猫',
      campus: 'shahe',
      status: 'approved',
      deleted: false,
      photos: [pendingPhoto({ photoId: 'ph2' })],
      pendingEdit: { fields: { name: '新名字' }, editBy: 'u1', editAt: 1 },
    },
    { _id: 'c3', name: '正常猫', campus: 'shahe', status: 'approved', deleted: false, photos: [] },
  ]);

  const out = await listPending({ db, user: owner });
  assert.equal(out.pendingNew.length, 1);
  assert.equal(out.pendingEdits.length, 1);
  // 新提交档案自带的照片只在「新提交」里审，不再重复出现在「待审照片」
  assert.equal(out.pendingPhotos.length, 1);
  assert.equal(out.pendingPhotos[0].catId, 'c2');
  assert.equal(out.pendingPhotos[0].photoId, 'ph2');
  assert.deepEqual(out.counts, { newCats: 1, edits: 1, photos: 1, total: 3 });

  const counts = await countPending({ db, user: owner });
  assert.equal(counts.total, 3);
});

test('approve：通过新提交时照片一起过审并补封面', async () => {
  const db = makeDb([
    {
      _id: 'c1',
      name: '待审新猫',
      status: 'pending',
      deleted: false,
      photos: [pendingPhoto({ takenMonth: '2001-03' }), pendingPhoto({ photoId: 'ph2', createdAt: 6 })],
      coverPhotoId: null,
    },
  ]);
  const out = await approve({ db, user: owner, payload: { id: 'c1' } });
  assert.equal(out.approved, true);
  const saved = db.state[0];
  assert.equal(saved.status, 'approved');
  assert.equal(saved.photos.every((p) => p.status === 'approved'), true);
  assert.equal(saved.coverPhotoId, 'ph1');
  assert.equal(saved.photos[0].takenMonth, '2001-03', '审核通过保留拍摄月份');
});

test('approvePhoto：通过单张待审照片，无封面时自动成为封面', async () => {
  const db = makeDb([
    {
      _id: 'c1',
      name: '猫',
      status: 'approved',
      deleted: false,
      photos: [pendingPhoto({ takenMonth: '2001-03' })],
      coverPhotoId: null,
    },
  ]);
  const out = await approvePhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'ph1' } });
  assert.equal(out.approved, true);
  assert.equal(out.coverPhotoId, 'ph1');
  assert.equal(db.state[0].photos[0].status, 'approved');
  assert.equal(db.state[0].photos[0].takenMonth, '2001-03', '单张通过也保留拍摄月份');

  // 重复审核同一张 → CONFLICT
  await assert.rejects(
    () => approvePhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'ph1' } }),
    (e) => e.code === 'CONFLICT'
  );
});

test('rejectPhoto：标记为已驳回（不删照片，上传者可自行删除），封面回退到下一张已通过照片', async () => {
  const db = makeDb([
    {
      _id: 'c1',
      name: '猫',
      status: 'approved',
      deleted: false,
      photos: [pendingPhoto(), { photoId: 'ph-ok', fileId: FILE_ID, status: 'approved', createdAt: 1 }],
      coverPhotoId: 'ph1',
    },
  ]);
  const out = await rejectPhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'ph1' } });
  assert.equal(out.rejected, true);
  assert.equal(db.state[0].photos.length, 2, '驳回不删除照片：上传者要能看到已驳回并自行删除');
  assert.equal(db.state[0].photos[0].status, 'rejected');
  assert.equal(db.state[0].coverPhotoId, 'ph-ok', '封面失效时回退到最早的已通过照片');

  // 已通过的照片不能再走「驳回」
  await assert.rejects(
    () => rejectPhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'ph-ok' } }),
    (e) => e.code === 'CONFLICT'
  );
});

test('新提交档案的照片不进「待审照片」队列，也不能单独审核', async () => {
  const db = makeDb([
    { _id: 'c1', name: '待审新猫', status: 'pending', deleted: false, photos: [pendingPhoto()], coverPhotoId: null },
  ]);

  const out = await listPending({ db, user: owner });
  assert.equal(out.pendingNew.length, 1);
  assert.equal(out.pendingPhotos.length, 0);
  assert.deepEqual(out.counts, { newCats: 1, edits: 0, photos: 0, total: 1 });

  const pendingErr = (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.photoInPendingCat';
  await assert.rejects(
    () => approvePhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'ph1' } }),
    pendingErr
  );
  await assert.rejects(
    () => rejectPhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'ph1' } }),
    pendingErr
  );

  // 通过整个新提交后，照片随档案一起通过；此时档案已 approved，照片不再待审
  await approve({ db, user: owner, payload: { id: 'c1' } });
  const after = await listPending({ db, user: owner });
  assert.deepEqual(after.counts, { newCats: 0, edits: 0, photos: 0, total: 0 });
  assert.equal(db.state[0].photos[0].status, 'approved');
});

test('submitCat：照片拍摄月份随档案保存；缺省本月；非法/未来月份被拒', async () => {
  const db = makeDb([]);
  await submitCat({
    db,
    cloud,
    user,
    payload: { name: '带月份图', photoFileId: FILE_ID, photoTakenMonth: '2001-03' },
  });
  assert.equal(db.state[0].photos[0].takenMonth, '2001-03');

  const db2 = makeDb([]);
  await submitCat({ db: db2, cloud, user, payload: { name: '默认月份', photoFileId: FILE_ID } });
  assert.match(db2.state[0].photos[0].takenMonth, /^\d{4}-(0[1-9]|1[0-2])$/);

  for (const month of ['2026-13', '2999-01']) {
    const bad = makeDb([]);
    await assert.rejects(
      () => submitCat({ db: bad, cloud, user, payload: { name: '坏月份', photoFileId: FILE_ID, photoTakenMonth: month } }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.monthInvalid'
    );
    assert.equal(bad.state.length, 0);
  }
});
