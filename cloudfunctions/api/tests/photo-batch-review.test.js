'use strict';

// 批量照片审核（owner 2026-11-18）：
// 一次批量上传的多张照片按 batchId 合成一条审核条目，管理员可以多选后一次性通过/驳回；
// 未选中的照片继续等待审核，全部审完这条审核自然从列表消失。

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { uploadPhoto } = require('../handlers/photos');
const {
  listPending,
  countPending,
  getPhotoReview,
  reviewPhotos,
  approvePhoto,
  rejectPhoto,
} = require('../handlers/cats-admin');

const FILE = (n) => `cloud://env-1.bucket/cats/c1/${n}.jpg`;
const user = { _id: 'u1', role: 'user', nickname: '铲屎官_3966', nicknameSet: false };
const other = { _id: 'u2', role: 'user', nickname: '猫猫麻麻', nicknameSet: true };
const owner = { _id: 'o1', role: 'owner', nickname: '乐乐饲养员', nicknameSet: true };

function makeCloud() {
  const deleted = [];
  return {
    deleted,
    getWXContext: () => ({ ENV: 'env-1' }),
    async deleteFile({ fileList }) {
      deleted.push(...fileList);
      return { fileList };
    },
  };
}

function baseCat(photos = [], extra = {}) {
  return {
    _id: 'c1',
    name: '西特乐',
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    photos,
    coverPhotoId: null,
    submittedBy: 'o1',
    createdAt: 1,
    ...extra,
  };
}

function pending(photoId, extra = {}) {
  return {
    photoId,
    fileId: FILE(photoId),
    uploaderId: 'u1',
    uploaderNickname: null,
    status: 'pending',
    takenMonth: '2025-04',
    createdAt: 100,
    ...extra,
  };
}

function approved(photoId, extra = {}) {
  return pending(photoId, { status: 'approved', createdAt: 1, ...extra });
}

function dbWith({ cats = [], users = [] } = {}) {
  return createFakeDb({
    cats,
    users,
    cat_relations: [],
    config: [{ _id: 'app', photoReviewRequired: true }],
  });
}

test('uploadPhoto：batchId 随照片保存；非法 batchId 拒绝', async () => {
  const db = dbWith({ cats: [baseCat()] });
  const cloud = makeCloud();
  const out = await uploadPhoto({
    db,
    cloud,
    user,
    payload: { catId: 'c1', fileId: FILE('a'), takenMonth: '2025-04', batchId: 'b_1730000000000_ab12' },
  });
  // 返回给客户端的是投影字段（审计：不再透 DB 原始对象），batchId 只在库里
  assert.equal('batchId' in out.photo, false);
  assert.equal(db.get('cats', 'c1').photos[0].batchId, 'b_1730000000000_ab12');

  await assert.rejects(
    () => uploadPhoto({ db, cloud, user, payload: { catId: 'c1', fileId: FILE('b'), batchId: 'bad id!' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.invalidBatch'
  );
  assert.equal(db.get('cats', 'c1').photos.length, 1, '非法 batchId 不能落库');
});

test('listPending：同一次批量上传的照片合成一条审核，未分组的旧照片按猫+上传者合并', async () => {
  const db = dbWith({
    users: [
      { _id: 'u1', nickname: '铲屎官_3966', username: 'zqy01' },
      { _id: 'u2', nickname: '猫猫麻麻', username: 'tony_test01' },
    ],
    cats: [
      baseCat([
        pending('p1', { batchId: 'b1', createdAt: 100 }),
        pending('p2', { batchId: 'b1', createdAt: 101 }),
        pending('p3', { batchId: 'b2', createdAt: 200 }),
        pending('p4', { uploaderId: 'u1', createdAt: 300 }),
        pending('p5', { uploaderId: 'u1', createdAt: 301 }),
        pending('p6', { uploaderId: 'u2', createdAt: 400 }),
      ]),
    ],
  });

  const out = await listPending({ db, user: owner });
  assert.equal(out.pendingPhotos.length, 6, 'pendingPhotos 兼容数组仍逐张返回');
  assert.equal(out.counts.photos, 4, '按审核条目计数：b1 + b2 + legacy(u1) + legacy(u2)');
  assert.equal(out.counts.total, 4);
  const photoItems = out.items.filter((item) => item.type === 'photo');
  assert.equal(photoItems.length, 4);
  const b1 = photoItems.filter((item) => item.photoIds.indexOf('p1') >= 0)[0];
  assert.ok(b1, '同一批的两张合成一条');
  assert.equal(b1.photoCount, 2);
  assert.deepEqual(b1.photoIds.slice().sort(), ['p1', 'p2']);
  assert.equal(b1.photoId, b1.photoIds[0], '旧客户端兼容字段');
  assert.equal(b1.submitterName, '铲屎官_3966', 'users 表解析上传者昵称');
  assert.ok([FILE('p1'), FILE('p2')].indexOf(b1.thumbFileId) >= 0, '缩略图取组内一张待审照片');
  const legacyU1 = photoItems.filter((item) => item.photoCount === 2 && item.photoIds.indexOf('p4') >= 0)[0];
  assert.ok(legacyU1, '没有 batchId 的旧照片按猫+上传者合并');
  const legacyU2 = photoItems.filter((item) => item.photoIds.indexOf('p6') >= 0)[0];
  assert.equal(legacyU2.photoCount, 1);

  const counts = await countPending({ db, user: owner });
  assert.equal(counts.photos, 4);
});

test('getPhotoReview：管理员读一次提交的多张待审照片，带真实上传者昵称', async () => {
  const db = dbWith({
    users: [{ _id: 'u1', nickname: '铲屎官_3966', username: 'zqy01' }],
    cats: [
      baseCat([
        pending('p1', { batchId: 'b1' }),
        pending('p2', { batchId: 'b1' }),
        approved('p0'),
      ]),
    ],
  });

  const out = await getPhotoReview({ db, user: owner, payload: { catId: 'c1', photoIds: ['p1', 'p2', 'p0'] } });
  assert.deepEqual(out.photos.map((p) => p.photoId), ['p1', 'p2'], '只返回仍是待审的照片');
  assert.equal(out.uploaderName, '铲屎官_3966');
  assert.equal(out.photos[0].uploaderName, '铲屎官_3966', 'uploaderNickname 为空时按 uploaderId 解析');
  assert.equal(out.cat.name, '西特乐');

  await assert.rejects(
    () => getPhotoReview({ db, user: { _id: 'u9', role: 'user' }, payload: { catId: 'c1', photoIds: ['p1'] } }),
    (e) => e.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => getPhotoReview({ db, user: owner, payload: { catId: 'c1' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.audit.noSelection'
  );
  const pendingCat = dbWith({ cats: [baseCat([pending('x')], { status: 'pending' })] });
  await assert.rejects(
    () => getPhotoReview({ db: pendingCat, user: owner, payload: { catId: 'c1', photoIds: ['x'] } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.photoInPendingCat'
  );
});

test('reviewPhotos：只处理选中的照片，未选中的继续待审；全部审完条目消失', async () => {
  const db = dbWith({ cats: [baseCat([pending('p1', { batchId: 'b1' }), pending('p2', { batchId: 'b1' }), pending('p3', { batchId: 'b1' })])] });
  const cloud = makeCloud();

  const partly = await reviewPhotos({
    db,
    cloud,
    user: owner,
    payload: { catId: 'c1', photoIds: ['p1', 'p2'], action: 'approve' },
  });
  assert.equal(partly.approved, 2);
  assert.equal(partly.rejected, 0);
  assert.equal(partly.remaining, 1);
  assert.equal(partly.coverPhotoId, 'p1', '没有封面时用第一张通过的做封面');
  const saved = db.get('cats', 'c1');
  assert.deepEqual(saved.photos.map((p) => [p.photoId, p.status]), [
    ['p1', 'approved'],
    ['p2', 'approved'],
    ['p3', 'pending'],
  ]);
  let pendingOut = await listPending({ db, user: owner });
  assert.equal(pendingOut.counts.photos, 1, '未选中的那张仍在待审');

  const rest = await reviewPhotos({
    db,
    cloud,
    user: owner,
    payload: { catId: 'c1', photoIds: ['p3'], action: 'reject' },
  });
  assert.equal(rest.rejected, 1);
  assert.equal(rest.remaining, 0);
  assert.equal(db.get('cats', 'c1').photos.filter((p) => p.photoId === 'p3')[0].status, 'rejected', '驳回只改状态，照片保留给上传者查看/删除');
  assert.deepEqual(cloud.deleted, [], '用户删除前不清理文件');
  pendingOut = await listPending({ db, user: owner });
  assert.equal(pendingOut.counts.photos, 0, '全部审完这条审核完成');
  assert.equal(pendingOut.items.length, 0);
  assert.equal(db.get('cats', 'c1').coverPhotoId, 'p1', '已有封面不因驳回而丢失');
});

test('reviewPhotos：驳回时如果封面临时无效则回退到下一张已通过照片', async () => {
  const db = dbWith({ cats: [baseCat([approved('p0'), pending('p1')], { coverPhotoId: 'p1' })] });
  const cloud = makeCloud();
  const out = await reviewPhotos({
    db,
    cloud,
    user: owner,
    payload: { catId: 'c1', photoIds: ['p1'], action: 'reject' },
  });
  assert.equal(out.rejected, 1);
  assert.equal(db.get('cats', 'c1').coverPhotoId, 'p0');
});

test('reviewPhotos：非法 action / 未选 / 已被处理 / 非管理员都给明确错误', async () => {
  const db = dbWith({ cats: [baseCat([pending('p1')])] });
  const cloud = makeCloud();
  await assert.rejects(
    () => reviewPhotos({ db, cloud, user: owner, payload: { catId: 'c1', photoIds: ['p1'], action: 'nope' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.audit.actionInvalid'
  );
  await assert.rejects(
    () => reviewPhotos({ db, cloud, user: owner, payload: { catId: 'c1', action: 'approve' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.audit.noSelection'
  );
  await assert.rejects(
    () => reviewPhotos({ db, cloud, user: { _id: 'u9', role: 'user' }, payload: { catId: 'c1', photoIds: ['p1'], action: 'approve' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  // 已被处理：再点一次通过 → CONFLICT，不能重复写
  await reviewPhotos({ db, cloud, user: owner, payload: { catId: 'c1', photoIds: ['p1'], action: 'approve' } });
  await assert.rejects(
    () => reviewPhotos({ db, cloud, user: owner, payload: { catId: 'c1', photoIds: ['p1'], action: 'approve' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.nothingPending'
  );
});

test('reviewPhotos：旧单张接口 approvePhoto / rejectPhoto 仍按原语义工作', async () => {
  const db = dbWith({ cats: [baseCat([pending('p1'), pending('p2')])] });
  const cloud = makeCloud();
  const out = await approvePhoto({ db, cloud, user: owner, payload: { catId: 'c1', photoId: 'p1' } });
  assert.equal(out.approved, true);
  assert.equal(out.coverPhotoId, 'p1');
  await rejectPhoto({ db, cloud, user: owner, payload: { catId: 'c1', photoId: 'p2' } });
  assert.deepEqual(db.get('cats', 'c1').photos.map((p) => [p.photoId, p.status]), [
    ['p1', 'approved'],
    ['p2', 'rejected'],
  ]);
  assert.deepEqual(cloud.deleted, []);
});
