const test = require('node:test');
const assert = require('node:assert');
const { getConfig, initCollections, COLLECTIONS, DEFAULT_CONFIG } = require('../lib/bootstrap');

// 内存假 db：只实现 bootstrap 用到的调用
function fakeDb({ existing = [], configDoc = null } = {}) {
  const collections = new Set(existing);
  const docs = new Map();
  if (configDoc) docs.set('app', { _id: 'app', ...configDoc });
  return {
    collections,
    docs,
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (!docs.has(id)) throw new Error('document does not exist');
              return { data: docs.get(id) };
            },
            async set({ data }) {
              docs.set(id, { _id: id, ...data });
            },
          };
        },
        async add({ data }) {
          docs.set(data._id || 'gen', data);
          return { _id: data._id };
        },
      };
    },
    async createCollection(name) {
      if (collections.has(name)) {
        const e = new Error('collection already exists');
        e.errCode = -502005;
        throw e;
      }
      collections.add(name);
      return { errMsg: 'createCollection:ok' };
    },
  };
}

test('getConfig：config 缺失时懒创建默认文档', async () => {
  const db = fakeDb();
  const cfg = await getConfig(db);
  assert.deepEqual(cfg, {
    ownerClaimed: false,
    photoReviewRequired: false,
    aiEnabled: false,
  });
  assert.deepEqual(db.docs.get('app'), { _id: 'app', ...DEFAULT_CONFIG });
});

test('getConfig：已有文档时只返回公开开关（不带 ownerOpenid）', async () => {
  const db = fakeDb({ configDoc: { ownerClaimed: true, ownerOpenid: 'o-secret', aiEnabled: true } });
  const cfg = await getConfig(db);
  assert.equal(cfg.ownerClaimed, true);
  assert.equal(cfg.aiEnabled, true);
  assert.equal('ownerOpenid' in cfg, false);
});

test('initCollections：建出全部集合（含 v2 新集合）', async () => {
  const db = fakeDb();
  const out = await initCollections(db);
  assert.deepEqual(out.created.sort(), [...COLLECTIONS].sort());
  for (const name of COLLECTIONS) assert.equal(db.collections.has(name), true);
  // v2 新增集合必须在 COLLECTIONS 里，部署后 ensureCollections 才能建出来
  assert.ok(COLLECTIONS.includes('cat_favorites'));
  assert.ok(COLLECTIONS.includes('cat_relations'));
});

test('initCollections：已存在的集合跳过而不报错（幂等）', async () => {
  const db = fakeDb({ existing: ['users', 'cats'] });
  const out = await initCollections(db);
  assert.deepEqual(out.created.sort(), ['cat_favorites', 'cat_likes', 'cat_relations', 'comments', 'config']);
  assert.deepEqual(out.existed.sort(), ['cats', 'users']);
});

test('initCollections：已有 owner 后调用抛 FORBIDDEN', async () => {
  const db = fakeDb({ existing: [...COLLECTIONS], configDoc: { ownerClaimed: true } });
  await assert.rejects(() => initCollections(db), (e) => e.code === 'FORBIDDEN');
});
