'use strict';

// 待审照片可见性（owner 2026-11-18）：
// - 公开页面（详情/照片墙）：pending 只有上传者本人看得到，其他普通用户、管理员、创建者都看不到；
// - 审核详情：管理员用 getCat({ audit: true }) 审计入口才能读到待审照片，并解析真实上传者昵称。

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { projectCat } = require('../lib/project');
const { getCat } = require('../handlers/cats');

const APPROVED_PHOTO = {
  photoId: 'p-ok',
  fileId: 'cloud://env-1.bucket/cats/c1/ok.jpg',
  uploaderId: 'u-owner',
  uploaderNickname: '老上传者',
  status: 'approved',
  createdAt: 1,
};
const REJECTED_PHOTO = {
  photoId: 'p-rej',
  fileId: 'cloud://env-1.bucket/cats/c1/rej.jpg',
  uploaderId: 'u-uploader',
  uploaderNickname: null,
  status: 'rejected',
  createdAt: 3,
};
const PENDING_PHOTO = {
  photoId: 'p-new',
  fileId: 'cloud://env-1.bucket/cats/c1/new.jpg',
  uploaderId: 'u-uploader',
  uploaderNickname: null,
  status: 'pending',
  createdAt: 2,
};

function cat(extra = {}) {
  return {
    _id: 'c1',
    name: '西特乐',
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    breed: null,
    intro: '',
    personalityTags: [],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    likeTotal: 0,
    favoriteTotal: 0,
    submittedBy: 'u-owner',
    photos: [APPROVED_PHOTO, PENDING_PHOTO, REJECTED_PHOTO],
    coverPhotoId: 'p-ok',
    createdAt: 1,
    ...extra,
  };
}

function dbWithCat() {
  return createFakeDb({
    users: [
      { _id: 'u-owner', nickname: '乐乐饲养员', username: 'owner' },
      { _id: 'u-uploader', nickname: '铲屎官_3966', username: 'zqy01' },
    ],
    cats: [cat()],
    cat_relations: [],
  });
}

test('projectCat 公开投影：待审照片只有上传者本人可见（管理员也不可见）', () => {
  const mine = projectCat(cat(), 'user', 'u-uploader');
  assert.deepEqual(
    mine.photos.map((p) => p.photoId),
    ['p-ok', 'p-new'],
    '上传者本人能看到自己的待审照片；已驳回照片公开页面也不展示'
  );
  for (const [role, viewer] of [
    ['user', 'u-stranger'],
    ['user', null],
    ['admin', 'u-owner'],
    ['owner', 'u-owner'],
  ]) {
    const out = projectCat(cat(), role, viewer);
    assert.deepEqual(out.photos.map((p) => p.photoId), ['p-ok'], `${role}/${viewer} 不应看到待审照片`);
  }
});

test('getCat：普通用户/其他管理员/创建者的公开详情都不出现别人的待审照片', async () => {
  const db = dbWithCat();
  const stranger = await getCat({ db, user: { _id: 'u-stranger', role: 'user' }, payload: { id: 'c1' } });
  assert.deepEqual(stranger.cat.photos.map((p) => p.photoId), ['p-ok']);

  const admin = await getCat({ db, user: { _id: 'a1', role: 'admin' }, payload: { id: 'c1' } });
  assert.deepEqual(admin.cat.photos.map((p) => p.photoId), ['p-ok'], '管理员公开浏览也不应看到待审照片');

  const owner = await getCat({ db, user: { _id: 'o1', role: 'owner' }, payload: { id: 'c1' } });
  assert.deepEqual(owner.cat.photos.map((p) => p.photoId), ['p-ok']);
});

test('getCat：上传者本人仍能看到自己待审照片（带 pending 状态）', async () => {
  const db = dbWithCat();
  const out = await getCat({ db, user: { _id: 'u-uploader', role: 'user' }, payload: { id: 'c1' } });
  assert.deepEqual(out.cat.photos.map((p) => p.photoId), ['p-ok', 'p-new']);
  assert.equal(out.cat.photos[1].status, 'pending');
});

test('getCat audit 审计入口：管理员能读全部照片 + 解析真实上传者昵称；普通用户传 audit 无效', async () => {
  const db = dbWithCat();
  const admin = await getCat({
    db,
    user: { _id: 'a1', role: 'admin' },
    payload: { id: 'c1', audit: true },
  });
  assert.deepEqual(admin.cat.photos.map((p) => p.photoId), ['p-ok', 'p-new', 'p-rej']);
  const pending = admin.cat.photos.filter((p) => p.photoId === 'p-new')[0];
  assert.equal(pending.uploaderId, 'u-uploader');
  assert.equal(pending.uploaderName, '铲屎官_3966', 'uploaderNickname 为空时用 users 表解析');
  assert.equal(pending.status, 'pending');

  const normal = await getCat({
    db,
    user: { _id: 'u-stranger', role: 'user' },
    payload: { id: 'c1', audit: true },
  });
  assert.deepEqual(normal.cat.photos.map((p) => p.photoId), ['p-ok'], 'audit 只对管理员生效');
});

test('getCat audit：users 表读失败时退回照片自带 uploaderNickname，不阻塞审核详情', async () => {
  const db = dbWithCat();
  db.collection = ((orig) => (name) => {
    if (name === 'users') {
      return {
        where() {
          return {
            limit() {
              return {
                async get() {
                  throw new Error('users unavailable');
                },
              };
            },
          };
        },
      };
    }
    return orig(name);
  })(db.collection);
  const admin = await getCat({
    db,
    user: { _id: 'a1', role: 'owner' },
    payload: { id: 'c1', audit: true },
  });
  const pending = admin.cat.photos.filter((p) => p.photoId === 'p-new')[0];
  assert.equal(pending.uploaderName, '');
});
