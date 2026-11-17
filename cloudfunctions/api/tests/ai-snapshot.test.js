'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('./fake-db');
const { buildAiSnapshot, AI_CAT_FIELDS } = require('../lib/ai-context');
const { getAiSnapshot } = require('../handlers/ai');

const NOW = Date.UTC(2026, 10, 17, 2, 0, 0);

function cat(id, extra) {
  return {
    _id: id,
    name: id,
    campus: 'xitucheng',
    status: 'approved',
    deleted: false,
    sex: 'male',
    breed: 'orange',
    birthYear: 2021,
    birthMonth: 5,
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    likeTotal: 3,
    location: '秘密地点 · 不要泄露',
    submittedBy: 'u-secret',
    rejectReason: '内部理由',
    pendingEdit: { fields: { name: 'x' }, editBy: 'u1' },
    photos: [
      { photoId: 'p1', fileId: 'cloud://env.bucket/secret/cat.png', uploaderId: 'u-secret', uploaderNickname: '某人', status: 'approved', createdAt: 1 },
    ],
    coverPhotoId: 'p1',
    createdAt: NOW - 1000,
    ...extra,
  };
}

function sampleDb() {
  return createFakeDb({
    cats: [
      cat('a', { name: '橘座', sex: 'female' }),
      cat('b', { name: '小灰', sex: 'male' }),
      cat('pending', { status: 'pending', name: '待审猫' }),
      cat('deleted', { deleted: true, name: '已删猫' }),
      cat('legacy', { breed: undefined, birthYear: undefined, sex: undefined }),
    ],
    cat_relations: [
      // type 语义：b 是 a 的 mother
      { _id: 'a_b', aId: 'a', bId: 'b', type: 'mother' },
    ],
  });
}

test('buildAiSnapshot：返回 generatedAt / stats / cats', async () => {
  const snap = await buildAiSnapshot(sampleDb(), { now: NOW });
  assert.equal(snap.generatedAt, NOW);
  assert.equal(typeof snap.stats.total, 'number');
  assert.equal(snap.stats.total, 3, '只含 approved 且未删（a/b/legacy）');
  assert.equal(Array.isArray(snap.cats), true);
  assert.equal(snap.cats.length, 3);
});

test('buildAiSnapshot：单猫字段严格白名单，不含 location/photos/uploader/openid 等', async () => {
  const snap = await buildAiSnapshot(sampleDb(), { now: NOW });
  const keys = Object.keys(snap.cats[0]).sort();
  assert.deepEqual(keys, [...AI_CAT_FIELDS].sort());

  const serialized = JSON.stringify(snap);
  for (const secret of [
    '秘密地点',
    'cloud://env.bucket/secret',
    'u-secret',
    'uploaderId',
    '照片',
    '内部理由',
    'pendingEdit',
    'openid',
    'token',
    'passwordHash',
    'rejectReason',
  ]) {
    assert.equal(serialized.includes(secret), false, `AI 快照不能包含敏感内容：${secret}`);
  }
});

test('buildAiSnapshot：关系摘要双边 type/名字，且目标过滤 approved !deleted', async () => {
  const db = sampleDb();
  // 加一条指向待审猫的关系：不应出现在任何摘要里
  db.collections.get('cat_relations').set('a_pending', { _id: 'a_pending', aId: 'a', bId: 'pending', type: 'friend' });
  const snap = await buildAiSnapshot(db, { now: NOW });
  const byId = {};
  snap.cats.forEach((row) => {
    byId[row.id] = row;
  });
  // a(female) 看 b：b 是 mother
  assert.deepEqual(byId.a.relations, [{ type: 'mother', name: '小灰' }]);
  // b(male) 看 a：a 是 daughter（inverse(mother, female)）
  assert.deepEqual(byId.b.relations, [{ type: 'daughter', name: '橘座' }]);
  assert.deepEqual(byId.legacy.relations, []);
});

test('buildAiSnapshot：旧数据缺字段时用稳定默认值（breed/birthYear/sex null）', async () => {
  const snap = await buildAiSnapshot(sampleDb(), { now: NOW });
  const legacy = snap.cats.find((row) => row.id === 'legacy');
  assert.equal(legacy.breed, null);
  assert.equal(legacy.birthYear, null);
  assert.equal(legacy.sex, null);
  assert.equal(legacy.isMissing, false);
});

test('buildAiSnapshot：待审 / 已删猫不进入快照', async () => {
  const snap = await buildAiSnapshot(sampleDb(), { now: NOW });
  const ids = snap.cats.map((row) => row.id);
  assert.equal(ids.includes('pending'), false);
  assert.equal(ids.includes('deleted'), false);
});

test('getAiSnapshot handler：无需登录即可返回快照', async () => {
  const snap = await getAiSnapshot({ db: sampleDb() });
  assert.equal(typeof snap.generatedAt, 'number');
  assert.equal(snap.cats.length, 3);
});
