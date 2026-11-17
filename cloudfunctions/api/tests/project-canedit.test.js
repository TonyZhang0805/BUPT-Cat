const test = require('node:test');
const assert = require('node:assert');
const { projectCat } = require('../lib/project');

// projectCat 的 canEdit：客户端据此决定是否显示「编辑档案」。
// - admin / owner：恒 true
// - 普通登录用户：只对 approved 的猫 true（改别人的也可以 → 提待审编辑）
// - 匿名（无 viewerId）：false

function cat(extra = {}) {
  return {
    _id: 'c1',
    name: '橘座',
    campus: 'xitucheng',
    photos: [],
    status: 'approved',
    deleted: false,
    submittedBy: 'u2',
    ...extra,
  };
}

test('canEdit：admin / owner 对 approved / pending / rejected 恒为 true', () => {
  for (const role of ['admin', 'owner']) {
    for (const status of ['approved', 'pending', 'rejected']) {
      assert.equal(projectCat(cat({ status }), role, 'a1').canEdit, true, `${role}/${status}`);
    }
  }
});

test('canEdit：普通登录用户对 approved 猫 true，对 pending / rejected 猫 false', () => {
  assert.equal(projectCat(cat({ status: 'approved' }), 'user', 'u9').canEdit, true);
  assert.equal(projectCat(cat({ status: 'pending' }), 'user', 'u9').canEdit, false);
  assert.equal(projectCat(cat({ status: 'rejected' }), 'user', 'u9').canEdit, false);
  // 自己提交的待审猫也还不能编辑（避免绕过审核）
  assert.equal(projectCat(cat({ status: 'pending', submittedBy: 'u9' }), 'user', 'u9').canEdit, false);
});

test('canEdit：匿名 / viewerId 缺失 → false（即便猫是 approved）', () => {
  assert.equal(projectCat(cat(), undefined, undefined).canEdit, false);
  assert.equal(projectCat(cat(), null, null).canEdit, false);
  assert.equal(projectCat(cat(), 'user', undefined).canEdit, false);
  assert.equal(projectCat(cat(), 'user', null).canEdit, false);
});
