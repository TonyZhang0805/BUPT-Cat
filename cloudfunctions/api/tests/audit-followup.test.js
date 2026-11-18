'use strict';

// v2.13.4 复查修复回归（服务端审计 follow-up）：
// - approve 并发同名 TOCTOU；updateCat 并发局部字段写 + 只允许已通过档案
// - 注销账号时 pending/rejected 提交与关系级联
// - updateMySubmission 关系写失败 → INTERNAL（不冒充 VALIDATION）且不丢已清理文件
// - 照片数量上限/超限明确报错；云文件引用扫描跨页；撤回与编辑交错清理最新文件
// - 读侧状态位归一
const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { deleteCloudFiles } = require('../lib/cloud-files');
const { projectCat } = require('../lib/project');
const {
  updateMySubmission,
  deleteMySubmission,
  approve,
  updateCat,
} = require('../handlers/cats-admin');
const { deletePhotos } = require('../handlers/photos');
const { deleteAccount } = require('../handlers/account');

const FILE_OLD = 'cloud://env-1.bucket/cats/old.jpg';
const FILE_NEW = 'cloud://env-1.bucket/cats/new.jpg';
const FILE_VICTIM = 'cloud://env-1.bucket/cats/victim.jpg';
const FILE_UNREF = 'cloud://env-1.bucket/cats/unref.jpg';
const user = { _id: 'u1', role: 'user', nickname: '用户一', nicknameSet: true };
const admin = { _id: 'a1', role: 'admin', nickname: '管理员', nicknameSet: true };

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

function photo(photoId, fileId) {
  return {
    photoId,
    fileId,
    uploaderId: 'u1',
    uploaderNickname: '用户一',
    status: 'pending',
    takenMonth: '2026-11',
    createdAt: 120,
  };
}

// ---------- approve 并发同名 ----------

test('approve 并发同名：最终最多 1 条 approved，绝不出现两条同名通过', async () => {
  for (let i = 0; i < 5; i += 1) {
    const db = createFakeDb(
      {
        cats: [
          cat('a', { name: '咪咪', createdAt: 1 }),
          cat('b', { name: '咪咪', createdAt: 2 }),
        ],
      },
      { latency: { get: 2, update: 2 } }
    );
    await Promise.allSettled([
      approve({ db, user: admin, payload: { id: 'a' } }),
      approve({ db, user: admin, payload: { id: 'b' } }),
    ]);
    const approved = db.all('cats').filter((row) => row.status === 'approved');
    assert.ok(approved.length <= 1, `出现 ${approved.length} 条同名已通过档案`);
  }
});

// ---------- updateCat 并发局部字段 ----------

test('updateCat 并发改不同字段：两处修改都保留（不整段覆盖）', async () => {
  const db = createFakeDb(
    { cats: [cat('c1', { status: 'approved', name: '旧名', intro: '旧简介' })] },
    { latency: { get: 2, update: 2 } }
  );
  await Promise.all([
    updateCat({ db, user: admin, payload: { id: 'c1', fields: { name: '新名字' } } }),
    updateCat({ db, user: admin, payload: { id: 'c1', fields: { intro: '新简介' } } }),
  ]);
  const saved = db.get('cats', 'c1');
  assert.equal(saved.name, '新名字', '改名不能被并发改简介覆盖');
  assert.equal(saved.intro, '新简介', '改简介不能被并发改名覆盖');
});

test('updateCat：未通过档案不可直接编辑（只允许已通过档案）', async () => {
  const db = createFakeDb({ cats: [cat('c1', { status: 'pending' })] });
  await assert.rejects(
    () => updateCat({ db, user: admin, payload: { id: 'c1', fields: { name: 'x' } } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.cat.notEditable'
  );
  assert.equal(db.get('cats', 'c1').name, 'c1');
});

// ---------- 注销账号级联 ----------

test('注销账号：pending + rejected 提交一起软删并清关系，approved 档案保留', async () => {
  const db = createFakeDb({
    users: [{ _id: 'u1', role: 'user', nickname: '用户一' }],
    cats: [
      cat('c-pending', { status: 'pending' }),
      cat('c-rejected', { status: 'rejected' }),
      cat('c-approved', { status: 'approved' }),
      cat('c-target', { status: 'approved', name: '目标猫' }),
    ],
    cat_relations: [
      { _id: 'c-pending_c-target', aId: 'c-pending', bId: 'c-target', type: 'friend', inverseType: 'friend' },
      { _id: 'c-rejected_c-target', aId: 'c-rejected', bId: 'c-target', type: 'friend', inverseType: 'friend' },
    ],
  });
  await deleteAccount({ db, user: { _id: 'u1', role: 'user' } });
  assert.equal(db.get('cats', 'c-pending').deleted, true);
  assert.equal(db.get('cats', 'c-rejected').deleted, true, '被驳回提交也要清理');
  assert.equal(db.get('cats', 'c-approved').submittedBy, null, '已通过档案保留但解绑提交人');
  assert.equal(db.all('cat_relations').length, 0, '两类未通过提交的关系都要清');
});

// ---------- updateMySubmission 关系写失败 ----------

function brokenRelationsDb(base) {
  return {
    ...base,
    collection(name) {
      const c = base.collection(name);
      if (name !== 'cat_relations') return c;
      return {
        ...c,
        add: async () => {
          throw new Error('relations db down');
        },
        where(cond) {
          const q = c.where(cond);
          q.get = async () => {
            throw new Error('relations db down');
          };
          return q;
        },
      };
    },
  };
}

test('updateMySubmission：关系写失败返回 INTERNAL（不冒充 VALIDATION），猫/照片已保存且旧文件已清', async () => {
  const deleted = [];
  const base = createFakeDb({
    cats: [
      cat('c1', { photos: [photo('p1', FILE_OLD)] }),
      cat('c2', { status: 'approved', name: '好友猫' }),
    ],
    cat_relations: [],
  });
  const db = brokenRelationsDb(base);
  await assert.rejects(
    () =>
      updateMySubmission({
        db,
        cloud: makeCloud(deleted),
        user,
        payload: {
          catId: 'c1',
          fields: { name: '关系失败' },
          keepPhotoIds: ['p1'],
          replacePhotoId: 'p1',
          photoFileId: FILE_NEW,
          photoSize: 1000,
          photoTakenMonth: '2026-11',
          relations: [{ catId: 'c2', type: 'friend' }],
        },
      }),
    (e) => e.code === 'INTERNAL'
  );
  const saved = base.get('cats', 'c1');
  assert.equal(saved.name, '关系失败', '猫字段已落库');
  assert.equal(saved.photos[0].fileId, FILE_NEW, '新照片已落库');
  assert.deepEqual(deleted, [FILE_OLD], '被替换的旧文件仍要清理');
});

// ---------- 照片数量上限 ----------

test('deletePhotos：一次选择超过 100 张 → VALIDATION err.photo.tooManySelection（不静默截断）', async () => {
  const db = createFakeDb({ cats: [cat('c1', { status: 'approved' })] });
  const ids = [];
  for (let i = 0; i < 101; i += 1) ids.push(`p${i}`);
  await assert.rejects(
    () => deletePhotos({ db, cloud: makeCloud([]), user: admin, payload: { catId: 'c1', photoIds: ids } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.tooManySelection'
  );
});

// ---------- F1 引用扫描跨页 ----------

test('deleteCloudFiles：引用扫描跨 >100 只猫仍能识别被引用文件', async () => {
  const deleted = [];
  const cats = [];
  for (let i = 0; i < 130; i += 1) {
    cats.push(cat(`c${i}`, { status: 'approved', submittedBy: 'u2' }));
  }
  cats[120].photos = [photo('pv', FILE_VICTIM, { status: 'approved', uploaderId: 'u2' })];
  const db = createFakeDb({ cats });
  await deleteCloudFiles(db, makeCloud(deleted), [FILE_VICTIM, FILE_UNREF]);
  assert.deepEqual(deleted, [FILE_UNREF], '第 2 页引用的文件不能删，无引用文件照删');
});

// ---------- 撤回与编辑交错 ----------

test('deleteMySubmission 与 updateMySubmission 交错：提交后成功后撤回会清理最新文件', async () => {
  for (let i = 0; i < 5; i += 1) {
    const deleted = [];
    const db = createFakeDb(
      { cats: [cat('c1', { photos: [photo('p1', FILE_OLD)] })] },
      { latency: { get: 3, update: 3, remove: 3 } }
    );
    const results = await Promise.allSettled([
      updateMySubmission({
        db,
        cloud: makeCloud(deleted),
        user,
        payload: {
          catId: 'c1',
          fields: { name: '并发编辑' },
          keepPhotoIds: [],
          photoFileId: FILE_NEW,
          photoSize: 1000,
          photoTakenMonth: '2026-11',
        },
      }),
      deleteMySubmission({ db, cloud: makeCloud(deleted), user, payload: { catId: 'c1' } }),
    ]);
    if (results[0].status === 'fulfilled' && results[1].status === 'fulfilled') {
      assert.ok(
        deleted.indexOf(FILE_NEW) >= 0,
        '编辑先落库时撤回必须清理最新照片文件，不能只清旧文件'
      );
    }
  }
});

// ---------- 读侧状态位归一 ----------

test('projectCat：字符串/数字状态位按布尔归一，与看板 === true 口径一致', () => {
  const out = projectCat(
    {
      _id: 'c1',
      name: '脏数据猫',
      status: 'approved',
      photos: [],
      isNeutered: 'true',
      isAdopted: 1,
      isInCatStar: 'false',
      isMissing: 1,
    },
    'user',
    'u1'
  );
  assert.equal(out.isNeutered, false);
  assert.equal(out.isAdopted, false);
  assert.equal(out.isInCatStar, false);
  assert.equal(out.isMissing, false, '非布尔值统一按 false（与看板 === true 一致）');
});

// ---------- 复查二轮：updateCat 并发同名写后复查 ----------

test('updateCat 并发改成同名：最终同名 approved ≤1', async () => {
  for (let i = 0; i < 5; i += 1) {
    const db = createFakeDb(
      {
        cats: [
          cat('c1', { status: 'approved', name: '猫A' }),
          cat('c2', { status: 'approved', name: '猫B' }),
        ],
      },
      { latency: { get: 2, update: 2 } }
    );
    await Promise.allSettled([
      updateCat({ db, user: admin, payload: { id: 'c1', fields: { name: '同名猫' } } }),
      updateCat({ db, user: admin, payload: { id: 'c2', fields: { name: '同名猫' } } }),
    ]);
    const sameName = db.all('cats').filter((row) => row.status === 'approved' && row.name === '同名猫');
    assert.ok(sameName.length <= 1, `出现 ${sameName.length} 条同名 approved`);
  }
});
