const test = require('node:test');
const assert = require('node:assert');
const { buildSeedCats, buildSeedComments, TAG_KEYS, SEED_CAMPUS_COUNT } = require('../lib/seed-data');

const owner = { _id: 'u-owner', nickname: '小鱼干', nicknameSet: true };
const fileId = 'cloud://placeholder.png';

const cats = buildSeedCats({ fileId, owner, now: 1700000000000 });

test('种子猫 10 只，西土城与沙河各 5 只', () => {
  assert.equal(cats.length, 10);
  assert.equal(SEED_CAMPUS_COUNT, 5);
  assert.equal(cats.filter((c) => c.campus === 'xitucheng').length, 5);
  assert.equal(cats.filter((c) => c.campus === 'shahe').length, 5);
});

test('9 只有性别，1 只 sex=null（沙河）', () => {
  assert.equal(cats.filter((c) => c.sex !== null).length, 9);
  const nullSex = cats.filter((c) => c.sex === null);
  assert.equal(nullSex.length, 1);
  assert.equal(nullSex[0].campus, 'shahe');
});

test('2 只在喵星（isInCatStar）', () => {
  assert.equal(cats.filter((c) => c.isInCatStar).length, 2);
});

test('likeTotal 有并列，且都 ≥ 0', () => {
  const totals = cats.map((c) => c.likeTotal);
  assert.equal(new Set(totals).size < totals.length, true, '应存在并列赞数');
  assert.equal(totals.every((n) => Number.isInteger(n) && n >= 0), true);
});

test('未设昵称的 owner 灌数据时 uploaderNickname 为 null（设计 §5.3）', () => {
  const cats2 = buildSeedCats({ fileId, owner: { _id: 'u2', nicknameSet: false }, now: 1 });
  assert.equal(cats2[0].photos[0].uploaderNickname, null);
});

test('每只猫都有 1 张 approved 照片，字段结构完整（含 uploaderNickname 快照）', () => {
  for (const cat of cats) {
    assert.equal(cat.status, 'approved');
    assert.equal(cat.deleted, false);
    assert.equal(cat.submittedBy, owner._id);
    assert.ok(cat.photos.length >= 1);
    const photo = cat.photos[0];
    assert.equal(photo.fileId, fileId);
    assert.equal(photo.uploaderId, owner._id);
    assert.equal(photo.uploaderNickname, owner.nickname);
    assert.equal(photo.status, 'approved');
    assert.ok(photo.photoId);
  }
});

test('至少一只猫 coverPhotoId 为 null（测封面回退）', () => {
  assert.ok(cats.some((c) => c.coverPhotoId === null));
  assert.ok(cats.some((c) => c.coverPhotoId !== null));
});

test('personalityTags 全部来自枚举 key', () => {
  for (const cat of cats) {
    assert.ok(Array.isArray(cat.personalityTags));
    for (const tag of cat.personalityTags) {
      assert.ok(TAG_KEYS.includes(tag), `非法 tag: ${tag}`);
    }
  }
});

test('种子猫 _id 固定且唯一（可重复 seed 幂等）', () => {
  const ids = cats.map((c) => c._id);
  assert.equal(new Set(ids).size, 10);
  assert.equal(ids.every((id) => id.startsWith('seed-cat-')), true);
});

test('每只猫 2–3 条评论，评论字段完整', () => {
  const comments = buildSeedComments({ cats, owner, now: 1700000000000 });
  assert.ok(comments.length >= cats.length * 2);
  for (const cat of cats) {
    const list = comments.filter((c) => c.catId === cat._id);
    assert.ok(list.length >= 2 && list.length <= 3, `${cat._id} 评论数 ${list.length}`);
    for (const c of list) {
      assert.equal(c.deleted, false);
      assert.ok(c.nickname);
      assert.ok(c.content.length > 0 && c.content.length <= 200);
      assert.ok(c._id.startsWith('seed-comment-'));
    }
  }
});
