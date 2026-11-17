'use strict';

// 「我的提交 → 照片提交」：上传者视角的批量照片分组、每张审核状态、可删除规则。
// 规则（owner 2026-11-18）：
// - 同一次上传合成一条提交，点开看每张：已通过/已驳回有角标，待审无角标；
// - 待审/已驳回可删；已通过不可删；
// - 只要有一张已通过，就不能整组删除，只能逐张删未通过的；
// - 没有已通过时，整组删除 = 删掉这组全部照片。

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const {
  listMySubmissions,
  getMyPhotoSubmission,
  deleteMySubmission,
} = require('../handlers/cats-admin');

const FILE = (n) => `cloud://env-1.bucket/cats/c1/${n}.jpg`;
const user = { _id: 'u1', role: 'user', nickname: '铲屎官_3966', nicknameSet: false };
const other = { _id: 'u2', role: 'user', nickname: '猫猫麻麻', nicknameSet: true };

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

function photo(photoId, status, extra = {}) {
  return {
    photoId,
    fileId: FILE(photoId),
    uploaderId: 'u1',
    uploaderNickname: null,
    status,
    takenMonth: '2026-08',
    createdAt: 100,
    ...extra,
  };
}

function cat(id, photos, extra = {}) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    submittedBy: 'u2',
    photos,
    coverPhotoId: null,
    createdAt: 1,
    ...extra,
  };
}

function dbWith(cats) {
  return createFakeDb({ cats, users: [], cat_relations: [] });
}

test('listMySubmissions：同一次上传的照片合成一条，带张数/各状态计数/可删规则', async () => {
  const db = dbWith([
    cat('c1', [
      photo('p1', 'approved', { batchId: 'b1' }),
      photo('p2', 'rejected', { batchId: 'b1' }),
      photo('p3', 'pending', { batchId: 'b1' }),
      photo('p4', 'pending', { batchId: 'b2' }),
      photo('p5', 'rejected'),
      photo('p6', 'approved'),
      photo('p7', 'pending', { uploaderId: 'u2' }),
      photo('p8', 'approved', { batchId: 'b3' }),
    ]),
  ]);

  const out = await listMySubmissions({ db, user });
  const photoItems = out.items.filter((item) => item.type === 'photo');
  assert.equal(photoItems.length, 4, 'b1 / b2 / legacy(p5) / 全部通过的 b3；别人的照片不出现');

  const b1 = photoItems.filter((item) => item.photoIds.indexOf('p1') >= 0)[0];
  assert.equal(b1.photoCount, 3);
  assert.deepEqual(b1.deletableIds.slice().sort(), ['p2', 'p3'], '已通过的 p1 不能删');
  assert.equal(b1.approvedCount, 1);
  assert.equal(b1.rejectedCount, 1);
  assert.equal(b1.pendingCount, 1);
  assert.equal(b1.canDelete, false, '有一张已通过 → 不能整组删');
  assert.equal(b1.status, 'pending', '还有待审 → 条目状态待审核');
  assert.equal(b1.groupId, 'batch:b1@c1');

  const b2 = photoItems.filter((item) => item.photoIds.indexOf('p4') >= 0)[0];
  assert.equal(b2.photoCount, 1);
  assert.equal(b2.canDelete, true);

  const legacy = photoItems.filter((item) => item.photoIds.indexOf('p5') >= 0)[0];
  assert.equal(legacy.canDelete, true, '旧数据每张单独成组，已驳回可删');
  assert.equal(legacy.status, 'reviewed', '没有未审核照片 → 已审核');

  const approvedOnly = photoItems.filter((item) => item.photoIds.indexOf('p8') >= 0)[0];
  assert.ok(approvedOnly, '批量上传且全部通过的分组仍保留在列表（显示已审核）');
  assert.equal(approvedOnly.status, 'reviewed');
  assert.equal(approvedOnly.canDelete, false);
  assert.equal(approvedOnly.photoCount, 1);
  assert.equal(approvedOnly.groupId, 'batch:b3@c1');
});

test('listMySubmissions：照片提交只有待审核/已审核两种状态；无未审核 → 已审核且不可整组删', async () => {
  const db = dbWith([
    cat('c1', [
      photo('p1', 'approved', { batchId: 'b1' }),
      photo('p2', 'rejected', { batchId: 'b1' }),
    ]),
    cat('c2', [photo('p3', 'rejected', { batchId: 'b2' }), photo('p4', 'pending', { batchId: 'b2' })], { name: 'c2' }),
  ]);
  const out = await listMySubmissions({ db, user });
  const items = out.items.filter((item) => item.type === 'photo');
  assert.equal(items.length, 2);
  const reviewed = items.filter((item) => item.photoIds.indexOf('p1') >= 0)[0];
  assert.equal(reviewed.status, 'reviewed', '有已通过+已驳回、无待审 → 已审核');
  assert.equal(reviewed.canDelete, false);
  const pending = items.filter((item) => item.photoIds.indexOf('p4') >= 0)[0];
  assert.equal(pending.status, 'pending', '还有未审核 → 待审核');
});

test('getMyPhotoSubmission：返回每张状态与 canDelete；非本人 / 待审档案拒绝', async () => {
  const db = dbWith([
    cat('c1', [
      photo('p1', 'approved', { batchId: 'b1' }),
      photo('p2', 'rejected', { batchId: 'b1' }),
      photo('p3', 'pending', { batchId: 'b1' }),
    ]),
    cat('c2', [photo('p4', 'pending')], { status: 'pending' }),
  ]);

  const out = await getMyPhotoSubmission({ db, user, payload: { catId: 'c1', photoIds: ['p1', 'p2', 'p3'] } });
  assert.deepEqual(out.photos.map((p) => [p.photoId, p.status]), [
    ['p1', 'approved'],
    ['p2', 'rejected'],
    ['p3', 'pending'],
  ]);
  assert.deepEqual(out.counts, { approved: 1, rejected: 1, pending: 1 });
  assert.equal(out.canDelete, false);

  const onlyPending = dbWith([cat('c1', [photo('p1', 'pending'), photo('p2', 'rejected')])]);
  const pendingOut = await getMyPhotoSubmission({ db: onlyPending, user, payload: { catId: 'c1', photoIds: ['p1', 'p2'] } });
  assert.equal(pendingOut.canDelete, true, '没有已通过 → 可整组删除');

  await assert.rejects(
    () => getMyPhotoSubmission({ db, user: other, payload: { catId: 'c1', photoIds: ['p1'] } }),
    (e) => e.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => getMyPhotoSubmission({ db, user, payload: { catId: 'c2', photoIds: ['p4'] } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.photoInPendingCat'
  );
  await assert.rejects(
    () => getMyPhotoSubmission({ db, user, payload: { catId: 'c1' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.audit.noSelection'
  );
});

test('整组删除：没有已通过时可全部删；有已通过时只能逐张删未通过的', async () => {
  const cloud = makeCloud();
  const db = dbWith([
    cat('c1', [
      photo('p1', 'approved', { batchId: 'b1' }),
      photo('p2', 'rejected', { batchId: 'b1' }),
      photo('p3', 'pending', { batchId: 'b1' }),
    ]),
    cat('c2', [photo('p4', 'rejected', { batchId: 'b2' }), photo('p5', 'pending', { batchId: 'b2' })], { name: 'c2' }),
  ]);

  // c1 有已通过：整组删被拒
  await assert.rejects(
    () => deleteMySubmission({ db, cloud, user, payload: { catId: 'c1', photoIds: ['p1', 'p2', 'p3'] } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.photo.approvedCannotDelete'
  );
  // 但可以删未通过的 p2/p3；删完只剩已通过 → 条目保留并显示「已审核」
  await deleteMySubmission({ db, cloud, user, payload: { catId: 'c1', photoIds: ['p2', 'p3'] } });
  const mine = await listMySubmissions({ db, user });
  const left = mine.items.filter((item) => item.type === 'photo' && item.catId === 'c1')[0];
  assert.ok(left, '全部审完的批量上传仍保留在提交列表');
  assert.equal(left.status, 'reviewed');
  assert.equal(left.canDelete, false);
  assert.deepEqual(left.deletableIds, []);

  // c2 没有已通过：整组删除 = 删掉全部照片
  const out = await deleteMySubmission({ db, cloud, user, payload: { catId: 'c2', photoIds: ['p4', 'p5'] } });
  assert.deepEqual(out, { deleted: true, type: 'photo', count: 2 });
  assert.equal(db.get('cats', 'c2').photos.length, 0);
  assert.deepEqual(cloud.deleted, [FILE('p2'), FILE('p3'), FILE('p4'), FILE('p5')]);
});
