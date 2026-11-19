'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  photoStats,
  projectCat,
  projectComments,
  projectSearchResults,
  breedCatalog,
  buildCatalog,
  monthKey,
} = require('../data');
const { createStreamGuard, extractRefs, validSources, scan } = require('../guard');
const { estimateTokens } = require('../compress');
const { projectCat: projectCatRaw } = require('../data');

function rawCat(over) {
  return Object.assign(
    {
      _id: 'c1',
      name: '橘座',
      campus: 'xitucheng',
      sex: 'male',
      breed: 'orange',
      intro: '食堂门口的常驻橘猫',
      location: '西土城 · 学生食堂东门口',
      rejectReason: 'nope',
      submittedBy: 'u-secret',
      personalityTags: ['foodie', 'friendly'],
      likeTotal: 3,
      favoriteTotal: 2,
      photos: [
        { photoId: 'p1', fileId: 'cloud://a.jpg', status: 'approved', takenMonth: '2026-10', createdAt: 1000, uploaderId: 'u1' },
        { photoId: 'p2', fileId: 'cloud://b.jpg', status: 'approved', takenMonth: '2026-11', createdAt: 2000, uploaderId: 'u1' },
        { photoId: 'p3', fileId: 'cloud://c.jpg', status: 'pending', takenMonth: '2026-11', createdAt: 3000, uploaderId: 'u2' },
        { photoId: 'p4', fileId: 'cloud://d.jpg', status: 'rejected', takenMonth: '2026-09', createdAt: 4000, uploaderId: 'u2' },
      ],
      status: 'approved',
    },
    over || {}
  );
}

test('photoStats 只统计 approved 照片，不返回 fileId/uploader', () => {
  const stats = photoStats(rawCat().photos);
  assert.strictEqual(stats.count, 2);
  assert.deepStrictEqual(stats.takenMonths, { '2026-10': 1, '2026-11': 1 });
  assert.ok(stats.latestUploadMonth);
  const text = JSON.stringify(stats);
  assert.ok(!text.includes('cloud://'));
  assert.ok(!text.includes('uploader'));
});

test('projectCat 剔 location/rejectReason/submittedBy/photos 原数组', () => {
  const cat = projectCat(rawCat(), [
    { catId: 'c2', name: '团子', campus: 'shahe', sex: 'female', breed: 'mixed', type: 'friend', coverFileId: 'cloud://x' },
  ]);
  const text = JSON.stringify(cat);
  for (const bad of ['location', 'rejectReason', 'submittedBy', 'cloud://', 'fileId', 'uploader', '西土城 · 学生食堂']) {
    assert.ok(!text.includes(bad), `must not contain ${bad}`);
  }
  assert.strictEqual(cat.name, '橘座');
  assert.strictEqual(cat.photos.count, 2);
  assert.strictEqual(cat.relations[0].name, '团子');
  assert.strictEqual(cat.relations[0].typeZh, '朋友');
});

test('projectComments 去昵称/userId/canDelete', () => {
  const out = projectComments({
    comments: [
      { _id: 'm1', catId: 'c1', userId: 'u1', nickname: '小鱼干', content: '可爱', createdAt: 1, canDelete: true },
    ],
  });
  const text = JSON.stringify(out);
  assert.ok(!text.includes('nickname'));
  assert.ok(!text.includes('userId'));
  assert.ok(!text.includes('canDelete'));
  assert.strictEqual(out.comments[0].content, '可爱');
});

test('projectSearchResults 只接受 http(s) 并限制 5 条', () => {
  const out = projectSearchResults([
    { title: 'ok', url: 'https://example.com/a', snippet: 'x'.repeat(500) },
    { title: 'bad', url: 'javascript:alert(1)', snippet: 'x' },
    { title: 'dup', url: 'https://example.com/a', snippet: 'x' },
    ...Array.from({ length: 6 }, (_, i) => ({ title: `t${i}`, url: `https://e.com/${i}`, snippet: 's' })),
  ]);
  assert.ok(out.length <= 5);
  assert.strictEqual(out[0].domain, 'example.com');
  for (const item of out) assert.ok(/^https?:\/\//.test(item.url));
});

test('breedCatalog 为 39 key + 未知(null) = 40 项', () => {
  const list = breedCatalog();
  assert.strictEqual(list.length, 40);
  assert.strictEqual(list[39].key, null);
});

test('buildCatalog 合并两校区并去重；statsDigest 明确本月喵星=0', () => {
  const cat = projectCat(rawCat());
  const stats = {
    total: 1,
    existing: 1,
    adopted: 0,
    missing: 0,
    catStar: 0,
    neuter: { all: { n: 1, d: 1, rate: 100 }, existing: { n: 1, d: 1, rate: 100 } },
    gender: { male: { n: 1 }, female: { n: 0 }, unknown: { n: 0 } },
    month: { new: 1, adopted: 0, neutered: 0, missing: 0, catStar: 0 },
    breeds: [],
  };
  const catalog = buildCatalog({ xitucheng: [cat], shahe: [cat] }, stats);
  assert.strictEqual(catalog.cats.length, 1);
  assert.strictEqual(catalog.stats.total, 1);
  assert.strictEqual(catalog.campusCounts.xitucheng, 1);
  assert.strictEqual(catalog.campusStats.xitucheng.total, 1);
  assert.strictEqual(catalog.campusStats.xitucheng.neutered, 0);
  assert.strictEqual(catalog.campusStats.xitucheng.male, 1);
  assert.ok(catalog.statsDigest.indexOf('本月喵星 0') >= 0);
  assert.ok(catalog.statsDigest.indexOf('总猫数 1') >= 0);
});

test('60 只 catalog 规模预算：序列化 token 估算 < 20K', () => {
  const cats = Array.from({ length: 60 }, (_, i) =>
    projectCat(rawCat({ _id: `scale-${i}`, name: `测试猫${i}`, campus: i % 2 ? 'shahe' : 'xitucheng' }))
  );
  const stats = {
    total: 60,
    existing: 50,
    adopted: 4,
    missing: 3,
    catStar: 3,
    neuter: { all: { n: 30, d: 60, rate: 50 }, existing: { n: 25, d: 50, rate: 50 } },
    gender: { male: { n: 30 }, female: { n: 25 }, unknown: { n: 5 } },
    month: { new: 0, adopted: 0, neutered: 0, missing: 0, catStar: 0 },
    breeds: [],
  };
  const catalog = buildCatalog({ xitucheng: cats.slice(0, 30), shahe: cats.slice(30) }, stats);
  const tokens = estimateTokens(JSON.stringify(catalog));
  assert.ok(tokens < 20000, `catalog tokens=${tokens}`);
});

test('流式 Guard：命中 cloud:// 立即抛错；字段名正常放行', () => {
  const guard = createStreamGuard({ maxChars: 100 });
  assert.strictEqual(guard.push('橘座很可爱'), '橘座很可爱');
  assert.throws(() => guard.push('cloud://abc'), (e) => e.code === 'AI_UNAVAILABLE');
  const guard2 = createStreamGuard({ maxChars: 100 });
  assert.strictEqual(guard2.push('抱歉，不能提供 fileId 或 openid 这类内部字段。'), '抱歉，不能提供 fileId 或 openid 这类内部字段。');
  assert.strictEqual(scan('正常回答'), null);
});

test('流式 Guard 截断到 maxChars', () => {
  const guard = createStreamGuard({ maxChars: 5 });
  assert.strictEqual(guard.push('123456789'), '12345');
  assert.strictEqual(guard.truncated, true);
});

test('extractRefs 只保留回答中出现、且来自 catalog 的猫', () => {
  const refs = extractRefs('橘座和团子是朋友，奶糖不是。', [
    { id: 'c1', name: '橘座' },
    { id: 'c2', name: '团子' },
    { id: 'c3', name: '奶糖' },
  ]);
  assert.deepStrictEqual(refs.map((r) => r.name), ['橘座', '团子', '奶糖']);
});

test('validSources 只保留 http(s) 且 URL 去重', () => {
  const out = validSources([
    { title: 'a', url: 'https://a.com', domain: 'a.com' },
    { title: 'a-dup', url: 'https://a.com', domain: 'a.com' },
    { title: 'bad', url: 'cloud://x', domain: '' },
    { title: 'ftp', url: 'ftp://a.com', domain: 'a.com' },
  ]);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].url, 'https://a.com');
});

test('monthKey 按 UTC+8 计算', () => {
  // 2026-10-31T16:30:00Z = 2026-11-01 00:30 +08
  assert.strictEqual(monthKey(Date.UTC(2026, 9, 31, 16, 30)), '2026-11');
});


test('projectComments 最多 20 条进入 prompt，total 仍报全量', () => {
  const list = Array.from({ length: 25 }, (_, i) => ({ content: 'c' + i, createdAt: i }));
  const out = projectComments({ comments: list });
  assert.strictEqual(out.total, 25);
  assert.strictEqual(out.truncated, true);
  assert.strictEqual(out.comments.length, 20);
  assert.strictEqual(out.comments[19].content, 'c19');
});
