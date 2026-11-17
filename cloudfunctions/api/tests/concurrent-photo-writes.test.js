'use strict';

// 并发写 cats.photos 丢数据回归（owner 2026-11-18：一次提交上传 9 张照片，猫咪详情只显示 8 张）。
// 根因：v2.5 把客户端上传改成 3 路并发，但云函数 uploadPhoto 仍是
// 「读整条 cats.photos → 追加一张 → 整体写回」；两个请求同时读到同一份数组时，
// 后写回的把先写回的照片覆盖掉，于是「传 9 张只落库 8 张」。
// 审核 / 删除 / 替换照片同样是整段读-改-写，和上传交错时也会丢照片。
// 这里给假 db 的读/写加延迟，把竞态稳定放大成可复现的测试。

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { uploadPhoto } = require('../handlers/photos');
const { reviewPhotos, deleteMySubmission, replaceMyPendingPhoto } = require('../handlers/cats-admin');

const CAT_ID = 'c1';
const FILE = (name) => `cloud://env-1.bucket/cats/${CAT_ID}/${name}.jpg`;
const user = { _id: 'u1', role: 'user', nickname: '铲屎官', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '乐乐饲养员', nicknameSet: true };
const reviewer = { _id: 'a1', role: 'admin', nickname: '管理员', nicknameSet: true };
const cloud = {
  getWXContext: () => ({ ENV: 'env-1' }),
  deleteFile: async ({ fileList }) => ({ fileList }),
};

function baseCat(extra = {}) {
  return {
    _id: CAT_ID,
    name: '老黄',
    campus: 'shahe',
    status: 'approved',
    deleted: false,
    photos: [],
    coverPhotoId: null,
    likeTotal: 0,
    favoriteTotal: 0,
    createdAt: 1,
    updatedAt: 10,
    ...extra,
  };
}

function photo(n, extra = {}) {
  return {
    photoId: `p${n}`,
    fileId: FILE(`old${n}`),
    uploaderId: 'u9',
    uploaderNickname: '上传者',
    status: 'approved',
    takenMonth: '2026-11',
    createdAt: n,
    ...extra,
  };
}

// 读/写各 6ms 延迟：让并发请求都读到同一份旧数组，模拟真实云函数的网络/DB 延迟
function makeDb(cat, latency) {
  return createFakeDb(
    { cats: [cat], config: [{ _id: 'app', photoReviewRequired: true }] },
    { latency: latency || { get: 6, update: 6 } }
  );
}

function uploadMany(db, count, who, prefix) {
  const tasks = [];
  for (let i = 0; i < count; i += 1) {
    tasks.push(
      uploadPhoto({
        db,
        cloud,
        user: who,
        payload: {
          catId: CAT_ID,
          fileId: FILE(`${prefix}${i}`),
          size: 1000,
          takenMonth: '2026-11',
          batchId: 'b_batch1',
        },
      })
    );
  }
  return Promise.all(tasks);
}

test('普通用户 9 张照片并发上传：9 张全部落库，不再丢照片', async () => {
  const db = makeDb(baseCat());
  await uploadMany(db, 9, user, 'new');
  const cat = db.get('cats', CAT_ID);
  assert.equal(cat.photos.length, 9, `9 张并发上传应全部入库，实际 ${cat.photos.length} 张`);
  const ids = cat.photos.map((p) => p.photoId);
  assert.equal(new Set(ids).size, 9, '照片 id 不应重复');
  assert.ok(cat.photos.every((p) => p.status === 'pending'), '普通用户照片应进入待审');
  assert.ok(cat.photos.every((p) => p.batchId === 'b_batch1'), '同一次提交共用 batchId');
});

test('管理员（owner）9 张照片并发上传：9 张全部落库且自动通过', async () => {
  const db = makeDb(baseCat());
  await uploadMany(db, 9, owner, 'admin');
  const cat = db.get('cats', CAT_ID);
  assert.equal(cat.photos.length, 9);
  assert.ok(cat.photos.every((p) => p.status === 'approved'));
  assert.ok(cat.coverPhotoId, '没有封面时自动补一个');
  assert.ok(cat.photos.some((p) => p.photoId === cat.coverPhotoId), '封面必须指向真实存在的照片');
});

test('审核与并发上传交错：审核结果生效且新上传的照片不丢', async () => {
  const db = makeDb(
    baseCat({
      photos: [
        photo(1, { status: 'pending', uploaderId: 'u1' }),
        photo(2, { status: 'pending', uploaderId: 'u1' }),
        photo(3, { status: 'pending', uploaderId: 'u1' }),
      ],
    })
  );
  const review = reviewPhotos({
    db,
    cloud,
    user: reviewer,
    payload: { catId: CAT_ID, action: 'approve', photoIds: ['p1', 'p2'] },
  });
  const uploads = uploadMany(db, 3, user, 'mix');
  const [reviewOut] = await Promise.all([review, uploads]);
  assert.equal(reviewOut.approved, 2);
  const cat = db.get('cats', CAT_ID);
  assert.equal(cat.photos.length, 6, '审核写回不能覆盖并发上传的照片');
  const byId = new Map(cat.photos.map((p) => [p.photoId, p]));
  assert.equal(byId.get('p1').status, 'approved');
  assert.equal(byId.get('p2').status, 'approved');
  assert.equal(byId.get('p3').status, 'pending', '未选中的照片保持待审');
  const newPhotos = cat.photos.filter((p) => p.status === 'pending' && p.batchId === 'b_batch1');
  assert.equal(newPhotos.length, 3, '并发上传的 3 张都要在');
});

test('上传者删除待审照片与并发上传交错：删除生效且新照片不丢', async () => {
  const db = makeDb(
    baseCat({
      photos: [photo(0), photo(1, { status: 'pending', uploaderId: 'u1' })],
    })
  );
  const del = deleteMySubmission({
    db,
    cloud,
    user,
    payload: { catId: CAT_ID, photoIds: ['p1'] },
  });
  const uploads = uploadMany(db, 2, user, 'del');
  await Promise.all([del, uploads]);
  const cat = db.get('cats', CAT_ID);
  assert.equal(cat.photos.length, 3, '删 1 张 + 并发传 2 张 = 3 张');
  assert.ok(!cat.photos.some((p) => p.photoId === 'p1'), '被删除的照片不能再出现');
  assert.equal(cat.photos.filter((p) => p.batchId === 'b_batch1').length, 2);
});

test('替换待审照片与并发上传交错：替换生效且新照片不丢', async () => {
  const db = makeDb(
    baseCat({
      photos: [photo(0), photo(1, { status: 'pending', uploaderId: 'u1' })],
    })
  );
  const replace = replaceMyPendingPhoto({
    db,
    cloud,
    user,
    payload: { catId: CAT_ID, photoId: 'p1', fileId: FILE('replaced'), size: 1000, takenMonth: '2026-11' },
  });
  const uploads = uploadMany(db, 2, user, 'rep');
  await Promise.all([replace, uploads]);
  const cat = db.get('cats', CAT_ID);
  assert.equal(cat.photos.length, 4, '替换不改变数量：原有 2 张 + 并发上传 2 张');
  const target = cat.photos.find((p) => p.photoId === 'p1');
  assert.equal(target.fileId, FILE('replaced'));
  assert.equal(target.status, 'pending');
  assert.equal(cat.photos.filter((p) => p.batchId === 'b_batch1').length, 2);
});
