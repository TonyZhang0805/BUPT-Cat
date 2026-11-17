'use strict';

// 管理员照片墙批量删除（v2.10，owner 2026-11-18）：
// 选择模式勾选/全选后一次删除多张照片；权限仅 admin/owner；普通用户不能删；
// 删除后封面回退、云存储文件清理、photosVersion 递增；与并发上传交错时不丢照片。

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { deletePhotos, uploadPhoto } = require('../handlers/photos');

const CAT_ID = 'c1';
const FILE = (name) => `cloud://env-1.bucket/cats/${CAT_ID}/${name}.jpg`;
const admin = { _id: 'a1', role: 'admin', nickname: '管理员', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '乐乐饲养员', nicknameSet: true };
const user = { _id: 'u1', role: 'user', nickname: '铲屎官', nicknameSet: true };

function makeCloud(deleted) {
  return {
    deleted,
    getWXContext: () => ({ ENV: 'env-1' }),
    async deleteFile({ fileList }) {
      deleted.push(...fileList);
      return { fileList };
    },
  };
}

function photo(n, extra = {}) {
  return {
    photoId: `p${n}`,
    fileId: FILE(`p${n}`),
    uploaderId: 'o1',
    uploaderNickname: '乐乐饲养员',
    status: 'approved',
    takenMonth: '2026-11',
    createdAt: n,
    ...extra,
  };
}

function makeDb(photos, latency) {
  return createFakeDb(
    { cats: [{ _id: CAT_ID, name: '大白', status: 'approved', deleted: false, photos, coverPhotoId: 'p1', updatedAt: 10 }] },
    { latency: latency || {} }
  );
}

test('deletePhotos：管理员批量删除多张照片 → 数组移除、封面回退、文件清理、版本号递增', async () => {
  const deleted = [];
  const db = makeDb([photo(1), photo(2), photo(3)]);
  const cloud = makeCloud(deleted);
  const out = await deletePhotos({ db, cloud, user: admin, payload: { catId: CAT_ID, photoIds: ['p2', 'p3'] } });

  assert.deepEqual(out, { deleted: 2, photoIds: ['p2', 'p3'] });
  const cat = db.get('cats', CAT_ID);
  assert.deepEqual(cat.photos.map((p) => p.photoId), ['p1']);
  assert.equal(cat.coverPhotoId, 'p1', '封面仍存在时保留');
  assert.equal(cat.photosVersion, 1, '写 photos 必须递增版本号');
  assert.deepEqual(deleted.slice().sort(), [FILE('p2'), FILE('p3')].sort(), '删掉的照片文件要清理');
});

test('deletePhotos：删掉封面照片 → 封面回退到剩余第一张 approved；全删完封面为 null', async () => {
  const deleted = [];
  const db = makeDb([photo(1), photo(2), photo(3, { status: 'pending' })]);
  const cloud = makeCloud(deleted);
  await deletePhotos({ db, cloud, user: owner, payload: { catId: CAT_ID, photoIds: ['p1'] } });
  let cat = db.get('cats', CAT_ID);
  assert.equal(cat.coverPhotoId, 'p2', '封面已删时间回退到第一张已通过照片');
  assert.deepEqual(cat.photos.map((p) => p.photoId), ['p2', 'p3']);

  await deletePhotos({ db, cloud, user: owner, payload: { catId: CAT_ID, photoIds: ['p2', 'p3'] } });
  cat = db.get('cats', CAT_ID);
  assert.deepEqual(cat.photos, []);
  assert.equal(cat.coverPhotoId, null);
});

test('deletePhotos：只删选中的，未选中的照片（含待审）保持不动', async () => {
  const db = makeDb([photo(1), photo(2, { status: 'pending' }), photo(3)]);
  const cloud = makeCloud([]);
  const out = await deletePhotos({ db, cloud, user: admin, payload: { catId: CAT_ID, photoIds: ['p2'] } });
  assert.equal(out.deleted, 1);
  const cat = db.get('cats', CAT_ID);
  assert.deepEqual(cat.photos.map((p) => p.photoId), ['p1', 'p3']);
});

test('deletePhotos：普通用户 FORBIDDEN，且不写库不删文件', async () => {
  const deleted = [];
  const db = makeDb([photo(1), photo(2)]);
  const cloud = makeCloud(deleted);
  await assert.rejects(
    () => deletePhotos({ db, cloud, user, payload: { catId: CAT_ID, photoIds: ['p1', 'p2'] } }),
    (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.FORBIDDEN'
  );
  assert.equal(db.get('cats', CAT_ID).photos.length, 2);
  assert.equal(deleted.length, 0);
});

test('deletePhotos：没选照片 → VALIDATION err.photo.noSelection；猫不存在 → NOT_FOUND', async () => {
  const db = makeDb([photo(1)]);
  const cloud = makeCloud([]);
  await assert.rejects(
    () => deletePhotos({ db, cloud, user: admin, payload: { catId: CAT_ID, photoIds: [] } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.noSelection'
  );
  await assert.rejects(
    () => deletePhotos({ db, cloud, user: admin, payload: { catId: 'ghost', photoIds: ['p1'] } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound'
  );
});

test('deletePhotos：部分 id 已不存在 → 幂等跳过；全部不存在才报 err.photo.notFound', async () => {
  const db = makeDb([photo(1), photo(2)]);
  const cloud = makeCloud([]);
  const out = await deletePhotos({
    db,
    cloud,
    user: admin,
    payload: { catId: CAT_ID, photoIds: ['p1', 'ghost', 'p1'] },
  });
  assert.equal(out.deleted, 1, '重复/不存在的 id 不重复计数');
  assert.deepEqual(out.photoIds, ['p1']);
  assert.deepEqual(db.get('cats', CAT_ID).photos.map((p) => p.photoId), ['p2']);

  await assert.rejects(
    () => deletePhotos({ db, cloud, user: admin, payload: { catId: CAT_ID, photoIds: ['ghost1', 'ghost2'] } }),
    (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.photo.notFound'
  );
});

test('deletePhotos 与并发上传交错：批量删除生效且新上传照片不丢', async () => {
  const db = makeDb([photo(1), photo(2), photo(3), photo(4)], { get: 6, update: 6 });
  const cloud = makeCloud([]);
  const del = deletePhotos({ db, cloud, user: admin, payload: { catId: CAT_ID, photoIds: ['p1', 'p2'] } });
  const up = uploadPhoto({
    db,
    cloud,
    user: owner,
    payload: { catId: CAT_ID, fileId: FILE('new'), size: 1000, takenMonth: '2026-11', batchId: 'b_new' },
  });
  await Promise.all([del, up]);
  const cat = db.get('cats', CAT_ID);
  assert.equal(cat.photos.length, 3, '4 张删 2 张 + 并发传 1 张 = 3 张');
  const ids = cat.photos.map((p) => p.photoId);
  assert.ok(ids.indexOf('p1') < 0 && ids.indexOf('p2') < 0, '选中的两张要删掉');
  assert.ok(ids.indexOf('p3') >= 0 && ids.indexOf('p4') >= 0, '没选中的照片不能被覆盖丢失');
  assert.ok(ids.some((id) => id !== 'p3' && id !== 'p4'), '并发上传的新照片要在');
  assert.ok(cat.coverPhotoId && ids.indexOf(cat.coverPhotoId) >= 0, '封面必须指向真实存在的照片');
});
