const test = require('node:test');
const assert = require('node:assert');
const { uploadPhoto, setCover, deletePhoto } = require('../handlers/photos');

// 内存假 db：cats 单文档 get/update + config/app 单文档 get
function makeDb({ cats = [], config = null, configReadError = null } = {}) {
  const state = {
    cats: cats.map((c) => ({ ...c, photos: (c.photos || []).map((p) => ({ ...p })) })),
    config: config ? { ...config } : null,
    writes: [],
  };
  const catOf = (id) => state.cats.filter((c) => c._id === id)[0];
  return {
    state,
    catOf,
    collection(name) {
      return {
        // 极简 where/limit/get：deleteCloudFiles 做「文件是否仍被引用」扫描时需要
        where(cond) {
          return {
            limit() {
              return this;
            },
            async get() {
              if (name !== 'cats') throw new Error(`unexpected collection: ${name}`);
              return { data: state.cats };
            },
          };
        },
        doc(id) {
          return {
            async get() {
              if (name === 'config') {
                if (configReadError) throw configReadError;
                if (state.config) return { data: state.config };
                throw new Error('document not exist');
              }
              if (name === 'cats') {
                const cat = catOf(id);
                if (!cat) throw new Error('not found');
                return { data: cat };
              }
              throw new Error(`unexpected collection: ${name}`);
            },
            async update({ data }) {
              state.writes.push({ collection: name, id, data });
              if (name === 'cats') {
                const cat = catOf(id);
                if (cat) Object.assign(cat, data);
              }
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
const admin = { _id: 'a1', role: 'admin', nickname: '管理员', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '创建者', nicknameSet: true };
const user = { _id: 'u1', role: 'user', nickname: '用户', nicknameSet: true };

function approvedCat(extra = {}) {
  return {
    _id: 'c1',
    name: '三花',
    status: 'approved',
    deleted: false,
    photos: [],
    coverPhotoId: null,
    ...extra,
  };
}

function photo(extra = {}) {
  return { photoId: 'p1', fileId: FILE_ID, status: 'approved', createdAt: 1, uploaderId: 'u1', ...extra };
}

// ---------- uploadPhoto ----------

test('uploadPhoto：status=pending 的猫 → CONFLICT err.audit.photoInPendingCat（新保护）', async () => {
  const db = makeDb({ cats: [approvedCat({ status: 'pending' })], config: { photoReviewRequired: false } });
  await assert.rejects(
    () => uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: FILE_ID } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.photoInPendingCat'
  );
  assert.equal(db.state.writes.length, 0);
  assert.equal(db.catOf('c1').photos.length, 0);
});

test('uploadPhoto：status=rejected 的猫 → CONFLICT err.audit.photoInPendingCat（不能绕过审核塞图）', async () => {
  const db = makeDb({ cats: [approvedCat({ status: 'rejected' })], config: { photoReviewRequired: false } });
  await assert.rejects(
    () => uploadPhoto({ db, cloud, user: admin, payload: { catId: 'c1', fileId: FILE_ID } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.photoInPendingCat'
  );
  assert.equal(db.state.writes.length, 0);
  assert.equal(db.catOf('c1').photos.length, 0);
});

test('uploadPhoto：cloud://other-env... 非本环境 fileId → VALIDATION err.photo.invalidFileId', async () => {
  const db = makeDb({ cats: [approvedCat()], config: { photoReviewRequired: false } });
  await assert.rejects(
    () => uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: 'cloud://other-env.bucket/x.jpg' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidFileId'
  );
  assert.equal(db.state.writes.length, 0);
});

test('uploadPhoto：cloud://x/env-1y/... 这类子串构造必须被拒（isValidFileId 不能子串匹配）', async () => {
  const db = makeDb({ cats: [approvedCat()], config: { photoReviewRequired: false } });
  const crafted = [
    'cloud://x/env-1y/cats/a.jpg',
    'cloud://env-10.bucket/cats/a.jpg',
    'cloud://env-1x.bucket/cats/a.jpg',
    'https://evil.example.com/env-1/a.jpg',
  ];
  for (const fileId of crafted) {
    await assert.rejects(
      () => uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId } }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidFileId',
      `${fileId} 应被拒`
    );
  }
  assert.equal(db.state.writes.length, 0);
  assert.equal(db.catOf('c1').photos.length, 0);
});

test('uploadPhoto：本环境合法 fileId 正常落库（审核关闭 → approved 且无封面时自动设封面）', async () => {
  const db = makeDb({ cats: [approvedCat()], config: { photoReviewRequired: false } });
  const out = await uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: FILE_ID } });

  assert.equal(out.status, 'approved');
  assert.equal(out.photo.fileId, FILE_ID);
  const saved = db.catOf('c1');
  assert.equal(saved.photos.length, 1);
  assert.equal(saved.photos[0].status, 'approved');
  assert.equal(saved.coverPhotoId, saved.photos[0].photoId);
  assert.equal(db.state.writes.length, 1);
  assert.equal(db.state.writes[0].data.coverPhotoId, saved.photos[0].photoId);
});

// ---------- setCover ----------

test('setCover：照片不存在 / 非 approved → VALIDATION err.photo.notFound，且不写库', async () => {
  const db = makeDb({
    cats: [approvedCat({ photos: [photo({ photoId: 'p-pending', status: 'pending' })] })],
  });
  await assert.rejects(
    () => setCover({ db, user: admin, payload: { catId: 'c1', photoId: 'ghost' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.notFound'
  );
  await assert.rejects(
    () => setCover({ db, user: admin, payload: { catId: 'c1', photoId: 'p-pending' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.notFound'
  );
  assert.equal(db.state.writes.length, 0);
});

test('setCover：普通用户（含上传者本人）→ FORBIDDEN，且不写库', async () => {
  const db = makeDb({ cats: [approvedCat({ photos: [photo()] })] });
  await assert.rejects(
    () => setCover({ db, user, payload: { catId: 'c1', photoId: 'p1' } }),
    (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.FORBIDDEN'
  );
  assert.equal(db.state.writes.length, 0);
  assert.equal(db.catOf('c1').coverPhotoId, null);
});

test('setCover：管理员成功写 coverPhotoId', async () => {
  const db = makeDb({
    cats: [approvedCat({ photos: [photo({ photoId: 'p1' }), photo({ photoId: 'p2', createdAt: 2 })] })],
  });
  const out = await setCover({ db, user: owner, payload: { catId: 'c1', photoId: 'p2' } });

  assert.deepEqual(out, { coverPhotoId: 'p2' });
  assert.equal(db.catOf('c1').coverPhotoId, 'p2');
  assert.equal(db.state.writes.length, 1);
  assert.equal(db.state.writes[0].data.coverPhotoId, 'p2');
});

// ---------- deletePhoto ----------

test('deletePhoto：删除封面照片 → 封面回退到剩余第一张已通过照片', async () => {
  const db = makeDb({
    cats: [
      approvedCat({
        photos: [photo({ photoId: 'p1' }), photo({ photoId: 'p2', createdAt: 2 })],
        coverPhotoId: 'p1',
      }),
    ],
  });
  const out = await deletePhoto({ db, user: admin, payload: { catId: 'c1', photoId: 'p1' } });

  assert.deepEqual(out, { deleted: true, coverPhotoId: 'p2' });
  const saved = db.catOf('c1');
  assert.equal(saved.coverPhotoId, 'p2');
  assert.deepEqual(saved.photos.map((p) => p.photoId), ['p2']);
  assert.equal(db.state.writes.length, 1);
});

test('deletePhoto：删除后清理云存储文件', async () => {
  const files = [];
  const cloudWithDelete = {
    getWXContext: () => ({ ENV: 'env-1' }),
    async deleteFile({ fileList }) {
      files.push(...fileList);
    },
  };
  const db = makeDb({ cats: [approvedCat({ photos: [photo({ photoId: 'p1' })] })] });
  await deletePhoto({ db, cloud: cloudWithDelete, user: admin, payload: { catId: 'c1', photoId: 'p1' } });
  assert.deepEqual(files, [FILE_ID]);
});

test('deletePhoto：删除非封面照片 → 保留原封面', async () => {
  const db = makeDb({
    cats: [
      approvedCat({
        photos: [photo({ photoId: 'p1' }), photo({ photoId: 'p2', createdAt: 2 })],
        coverPhotoId: 'p1',
      }),
    ],
  });
  const out = await deletePhoto({ db, user: owner, payload: { catId: 'c1', photoId: 'p2' } });

  assert.deepEqual(out, { deleted: true, coverPhotoId: 'p1' });
  assert.equal(db.catOf('c1').coverPhotoId, 'p1');
  assert.deepEqual(db.catOf('c1').photos.map((p) => p.photoId), ['p1']);
});

test('deletePhoto：普通用户 FORBIDDEN；照片不存在 → NOT_FOUND，且都不写库', async () => {
  const db = makeDb({ cats: [approvedCat({ photos: [photo()] })] });
  await assert.rejects(
    () => deletePhoto({ db, user, payload: { catId: 'c1', photoId: 'p1' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => deletePhoto({ db, user: admin, payload: { catId: 'c1', photoId: 'ghost' } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.photo.notFound'
  );
  await assert.rejects(
    () => deletePhoto({ db, user: admin, payload: { catId: 'ghost-cat', photoId: 'p1' } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
  );
  assert.equal(db.state.writes.length, 0);
  assert.equal(db.catOf('c1').photos.length, 1);
});

test('uploadPhoto：config 读取抛非「文档不存在」异常 → 向上抛（fail-closed），不放行照片', async () => {
  const db = makeDb({ cats: [approvedCat()], configReadError: new Error('database error') });
  await assert.rejects(
    () => uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: FILE_ID, size: 1000 } }),
    (e) => e && e.message === 'database error'
  );
  // 修复前会吞掉异常、photoStatus(null) 默认 approved，审核开关形同虚设
  assert.equal(db.state.writes.length, 0, '读 config 失败时不能写照片');
  assert.equal(db.catOf('c1').photos.length, 0);
});

test('uploadPhoto：取不到 envId 时拒绝任何 cloud:// fileId（不能放行别的环境）', async () => {
  const db = makeDb({ cats: [approvedCat()], config: { photoReviewRequired: false } });
  const noEnvCloud = { getWXContext: () => ({}) };
  await assert.rejects(
    () => uploadPhoto({ db, cloud: noEnvCloud, user, payload: { catId: 'c1', fileId: FILE_ID, size: 1000 } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidFileId'
  );
  assert.equal(db.state.writes.length, 0);
});
