'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { projectCat, pickWritable, PUBLIC_CAT_FIELDS } = require('../lib/project');

const baseCat = {
  _id: 'c1',
  name: '橘座',
  campus: 'xitucheng',
  breed: 'orange',
  isMissing: true,
  favoriteTotal: 3,
  isNeutered: true,
  isAdopted: false,
  isInCatStar: false,
  sex: 'male',
  personalityTags: [],
  likeTotal: 5,
  status: 'approved',
  createdAt: 10,
  photos: [],
  location: '秘密地点',
  pendingEdit: { fields: {} },
  rejectReason: '内部理由',
  submittedBy: 'u2',
  openid: 'o-secret',
};

test('PUBLIC_CAT_FIELDS 增加 breed / isMissing / favoriteTotal（PRD §5.2）', () => {
  for (const field of ['breed', 'isMissing', 'favoriteTotal']) {
    assert.ok(PUBLIC_CAT_FIELDS.includes(field), `缺少 ${field}`);
  }
});

test('projectCat：非管理员能拿到 v2 展示字段', () => {
  const out = projectCat(baseCat, 'user');
  assert.equal(out.breed, 'orange');
  assert.equal(out.isMissing, true);
  assert.equal(out.favoriteTotal, 3);
});

test('projectCat：非管理员仍拿不到 location/pendingEdit/rejectReason/uploader', () => {
  const out = projectCat(baseCat, 'user');
  for (const key of ['location', 'pendingEdit', 'rejectReason', 'submittedBy', 'openid']) {
    assert.equal(key in out, false, `不能泄露 ${key}`);
  }
});

test('projectCat：旧数据缺 v2 字段时给稳定默认值', () => {
  const legacy = { _id: 'c2', name: '旧猫', photos: [] };
  const out = projectCat(legacy, 'user');
  assert.equal(out.breed, null, '未知品种不展示 → null');
  assert.equal(out.isMissing, false);
  assert.equal(out.favoriteTotal, 0);
});

test('pickWritable：普通用户提交可填 breed / isMissing，但仍不能填 location', () => {
  const out = pickWritable('user', 'submitCat', {
    name: '猫',
    breed: 'mixed',
    isMissing: true,
    location: 'x',
    favoriteTotal: 999,
  });
  assert.equal(out.breed, 'mixed');
  assert.equal(out.isMissing, true);
  assert.equal('location' in out, false);
  assert.equal('favoriteTotal' in out, false);
});

test('pickWritable：普通用户编辑不能改 isMissing；管理员可以', () => {
  const userOut = pickWritable('user', 'updateCat', { name: '猫', isMissing: true, breed: 'lihua' });
  assert.equal('isMissing' in userOut, false);
  assert.equal(userOut.breed, 'lihua');

  const adminOut = pickWritable('admin', 'updateCat', { name: '猫', isMissing: true });
  assert.equal(adminOut.isMissing, true);
});

test('pickWritable：关系字段不通过白名单（由 handler 单独处理，PRD §5.2）', () => {
  for (const action of ['submitCat', 'updateCat']) {
    for (const role of ['user', 'admin']) {
      const out = pickWritable(role, action, { name: '猫', relations: [{ catId: 'x', type: 'friend' }] });
      assert.equal('relations' in out, false, `${role}/${action} 不能让 relations 走白名单`);
    }
  }
});
