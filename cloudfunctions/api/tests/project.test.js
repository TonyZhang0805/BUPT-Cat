const test = require('node:test');
const assert = require('node:assert');
const { projectCat, pickWritable } = require('../lib/project');

const cat = {
  _id: 'c1',
  name: '橘座',
  campus: 'xitucheng',
  birthYear: 2021,
  birthMonth: 5,
  intro: '很胖',
  photos: [
    { photoId: 'p1', fileId: 'cloud://x', uploaderId: 'u1', uploaderNickname: null, status: 'approved', createdAt: 1 },
  ],
  coverPhotoId: 'p1',
  isNeutered: true,
  isAdopted: false,
  isInCatStar: false,
  sex: 'male',
  personalityTags: ['gentle'],
  location: '3号楼后',
  likeTotal: 5,
  status: 'approved',
  rejectReason: null,
  pendingEdit: null,
  deleted: false,
  submittedBy: 'u2',
  createdAt: 10,
  updatedAt: 20,
  secretField: '不应出现',
};

test('非管理员看不到 location 与 photos[].uploaderId', () => {
  const out = projectCat(cat, 'user');
  assert.equal('location' in out, false);
  assert.equal('uploaderId' in out.photos[0], false);
});

test('非管理员看不到 pendingEdit 与 rejectReason', () => {
  const out = projectCat({ ...cat, pendingEdit: { fields: {} }, rejectReason: '信息不全' }, 'user');
  assert.equal('pendingEdit' in out, false);
  assert.equal('rejectReason' in out, false);
});

test('非管理员看不到未列入白名单的字段', () => {
  assert.equal('secretField' in projectCat(cat, 'user'), false);
});

test('非管理员仍能拿到展示所需字段', () => {
  const out = projectCat(cat, 'user');
  assert.equal(out.name, '橘座');
  assert.equal(out.sex, 'male');
  assert.equal(out.likeTotal, 5);
  assert.equal(out.photos[0].photoId, 'p1');
});

test('照片拍摄月份 takenMonth 对普通用户/管理员都可见（审核需要）', () => {
  const withMonth = {
    ...cat,
    photos: [{ ...cat.photos[0], takenMonth: '2025-03' }],
  };
  assert.equal(projectCat(withMonth, 'user').photos[0].takenMonth, '2025-03');
  assert.equal(projectCat(withMonth, 'admin').photos[0].takenMonth, '2025-03');
  assert.equal('takenMonth' in projectCat(cat, 'user').photos[0], false, '老照片没有该字段时不伪造');
});

test('管理员能看到 location、rejectReason 与 uploaderId；历史 pendingEdit 不再下发（v2.12）', () => {
  const adminCat = { ...cat, pendingEdit: { fields: {} }, rejectReason: '信息不全' };
  const out = projectCat(adminCat, 'admin');
  assert.equal(out.location, '3号楼后');
  assert.equal('pendingEdit' in out, false, '待审编辑已移除，历史字段也不投影');
  assert.equal(out.rejectReason, '信息不全');
  assert.equal(out.photos[0].uploaderId, 'u1');
});

test('owner 与 admin 同权', () => {
  assert.equal(projectCat(cat, 'owner').location, '3号楼后');
});

test('缺 photos 时不崩，返回空数组', () => {
  const out = projectCat({ _id: 'c2', name: 'x' }, 'user');
  assert.deepEqual(out.photos, []);
});

test('普通用户提交丢弃 location/likeTotal，保留 sex', () => {
  const out = pickWritable('user', 'submitCat', {
    name: 'a', location: 'x', likeTotal: 999, sex: 'male', intro: 'i',
  });
  assert.deepEqual(out, { name: 'a', intro: 'i', sex: 'male' });
});

test('普通用户提交丢弃服务端字段（状态/封面/照片/删除标记/提交人）', () => {
  const out = pickWritable('user', 'submitCat', {
    name: 'a', status: 'approved', coverPhotoId: 'p1', photos: [], deleted: true, submittedBy: 'u9',
  });
  assert.deepEqual(out, { name: 'a' });
});

test('普通用户编辑丢弃 sex', () => {
  assert.deepEqual(pickWritable('user', 'updateCat', { name: 'a', sex: 'male', location: 'x' }), { name: 'a' });
});

test('管理员提交可写 location 与三个布尔', () => {
  const out = pickWritable('admin', 'submitCat', {
    name: 'a', location: '草地', isNeutered: true, isAdopted: false, isInCatStar: true, likeTotal: 999,
  });
  assert.deepEqual(out, {
    name: 'a', location: '草地', isNeutered: true, isAdopted: false, isInCatStar: true,
  });
});

test('未知 action 不返回任何字段', () => {
  assert.deepEqual(pickWritable('user', 'nopeAction', { name: 'a' }), {});
});

test('payload 非对象时不崩', () => {
  assert.deepEqual(pickWritable('user', 'submitCat', null), {});
});

test('待审照片：本人可见（带待审），其他人和管理员公开页面都看不到；audit 入口管理员可见', () => {
  const withPending = {
    ...cat,
    photos: [
      ...cat.photos,
      { photoId: 'p2', fileId: 'cloud://y', uploaderId: 'u3', uploaderNickname: null, status: 'pending', createdAt: 2 },
    ],
  };
  const mine = projectCat(withPending, 'user', 'u3');
  assert.equal(mine.photos.length, 2);
  assert.equal(mine.photos.filter((p) => p.photoId === 'p2')[0].status, 'pending');

  const stranger = projectCat(withPending, 'user', 'u9');
  assert.equal(stranger.photos.length, 1);
  assert.equal(stranger.photos[0].photoId, 'p1');

  const adminView = projectCat(withPending, 'admin');
  assert.equal(adminView.photos.length, 1, '管理员公开浏览不再看到待审照片');

  const auditView = projectCat(withPending, 'admin', undefined, { audit: true });
  assert.equal(auditView.photos.length, 2, '审核详情走 audit 入口才返回待审照片');
  assert.equal(projectCat(withPending, 'user', 'u9', { audit: true }).photos.length, 1, 'audit 只对管理员生效');
});

test('已驳回照片：公开页面（含上传者本人）都不展示，只在「我的提交 → 照片提交」里看', () => {
  const withRejected = {
    ...cat,
    photos: [
      ...cat.photos,
      { photoId: 'p-rej', fileId: 'cloud://y', uploaderId: 'u3', uploaderNickname: null, status: 'rejected', createdAt: 3 },
    ],
  };
  assert.deepEqual(projectCat(withRejected, 'user', 'u3').photos.map((p) => p.photoId), ['p1']);
  assert.deepEqual(projectCat(withRejected, 'admin', 'a1').photos.map((p) => p.photoId), ['p1']);
  const auditView = projectCat(withRejected, 'admin', 'a1', { audit: true });
  assert.ok(auditView.photos.some((p) => p.photoId === 'p-rej'), '审核详情仍能读到（用于展示历史状态）');
});

test('可写字段：普通用户提交新猫可填绝育/领养/喵星，但仍不能填 location；编辑时不能改这些状态位', () => {
  const submitted = pickWritable('user', 'submitCat', {
    name: '猫',
    isNeutered: true,
    isAdopted: false,
    isInCatStar: true,
    location: '3号楼后',
    likeTotal: 999,
  });
  assert.equal(submitted.isNeutered, true);
  assert.equal(submitted.isAdopted, false);
  assert.equal(submitted.isInCatStar, true);
  assert.equal('location' in submitted, false, 'location 仍仅管理员可写');
  assert.equal('likeTotal' in submitted, false);

  const edited = pickWritable('user', 'updateCat', { name: '猫', isNeutered: true, isInCatStar: true });
  assert.equal('isNeutered' in edited, false);
  assert.equal('isInCatStar' in edited, false);
});
