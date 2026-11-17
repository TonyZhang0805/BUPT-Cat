const test = require('node:test');
const assert = require('node:assert');
const { resolveCover, tabFilter, normalizeSort, sortCats } = require('../lib/cats-util');

const photos = [
  { photoId: 'p2', status: 'approved', createdAt: 200 },
  { photoId: 'p1', status: 'approved', createdAt: 100 },
  { photoId: 'p3', status: 'pending', createdAt: 50 },
];

test('coverPhotoId 指向 approved 的照片时用它', () => {
  assert.equal(resolveCover(photos, 'p1'), 'p1');
});

test('coverPhotoId 指向不存在/已删照片时回退到最早的 approved', () => {
  assert.equal(resolveCover(photos, 'p-gone'), 'p1');
  assert.equal(resolveCover(photos, null), 'p1');
});

test('coverPhotoId 指向 pending 照片时也算不可用，回退', () => {
  assert.equal(resolveCover(photos, 'p3'), 'p1');
});

test('只有 pending 照片时返回 null（页面用占位图）', () => {
  assert.equal(resolveCover([{ photoId: 'x', status: 'pending', createdAt: 1 }], 'x'), null);
});

test('photos 为空 / 非数组时返回 null', () => {
  assert.equal(resolveCover([], null), null);
  assert.equal(resolveCover(undefined, null), null);
});

test('tabFilter：校区 tab 只按 campus 过滤（含已回喵星的猫），纪念墙按 isInCatStar', () => {
  assert.deepEqual(tabFilter('xitucheng'), { campus: 'xitucheng' });
  assert.deepEqual(tabFilter('shahe'), { campus: 'shahe' });
  assert.deepEqual(tabFilter('memorial'), { isInCatStar: true });
});

test('sortCats：likes 按赞数降序，newest 按创建时间降序', () => {
  const c1 = { likeTotal: 5, createdAt: 100 };
  const c2 = { likeTotal: 9, createdAt: 300 };
  const c3 = { likeTotal: 5, createdAt: 200 };
  assert.deepEqual(sortCats([c1, c2, c3], 'likes').map((c) => c.likeTotal), [9, 5, 5]);
  assert.deepEqual(sortCats([c1, c2, c3], 'newest').map((c) => c.createdAt), [300, 200, 100]);
});

test('sortCats：未知排序回退到 newest，且不改动入参数组', () => {
  const c1 = { likeTotal: 1, createdAt: 100 };
  const c2 = { likeTotal: 2, createdAt: 300 };
  const input = [c1, c2];
  assert.deepEqual(sortCats(input, 'weird').map((c) => c.createdAt), [300, 100]);
  assert.deepEqual(input, [c1, c2]);
});

test('normalizeSort：newest 保留，未传 / likes / 非法值都归一为 likes', () => {
  assert.equal(normalizeSort('newest'), 'newest');
  assert.equal(normalizeSort('likes'), 'likes');
  assert.equal(normalizeSort(undefined), 'likes');
  assert.equal(normalizeSort('hot'), 'likes');
});
