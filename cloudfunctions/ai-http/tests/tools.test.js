'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { normalizeConfig } = require('../config');
const { createToolbox } = require('../tools');
const { AppError } = require('../errors');

const config = normalizeConfig({
  providers: [
    {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'test-key',
    },
  ],
  search: { enabled: false, provider: 'none' },
});

function rawCat(over) {
  return Object.assign(
    {
      _id: 'c1',
      name: '橘座',
      campus: 'xitucheng',
      sex: 'male',
      breed: 'orange',
      intro: '食堂常驻',
      location: '西土城 · 学生食堂东门口',
      likeTotal: 3,
      favoriteTotal: 1,
      personalityTags: ['foodie'],
      photos: [
        { photoId: 'p1', fileId: 'cloud://a', status: 'approved', takenMonth: '2026-10', createdAt: 1000, uploaderId: 'u1' },
        { photoId: 'p2', fileId: 'cloud://b', status: 'pending', takenMonth: '2026-11', createdAt: 2000, uploaderId: 'u2' },
      ],
      status: 'approved',
      deleted: false,
      createdAt: 1000,
    },
    over || {}
  );
}

function makeCallApi() {
  const calls = [];
  const callApi = async (action, payload, opts) => {
    calls.push({ action, payload, token: !!(opts && opts.token) });
    if (action === 'listCats') {
      return { cats: [rawCat({ myLikeCount: opts && opts.token ? 2 : undefined })] };
    }
    if (action === 'getCat') {
      if (payload.id === 'pending') {
        return { cat: rawCat({ _id: 'pending', status: 'pending', name: '待审猫' }), relations: [] };
      }
      return {
        cat: rawCat({ _id: payload.id }),
        relations: [
          { catId: 'c2', name: '团子', campus: 'shahe', sex: 'female', breed: 'mixed', type: 'friend', coverFileId: 'cloud://x' },
        ],
      };
    }
    if (action === 'getStats') {
      return { total: 1, existing: 1, adopted: 0, missing: 0, catStar: 0, breeds: [] };
    }
    if (action === 'listComments') {
      return {
        comments: [
          { _id: 'm1', catId: 'c1', userId: 'u1', nickname: '小鱼干', content: '可爱', createdAt: 1, canDelete: false },
        ],
      };
    }
    if (action === 'listFavorites') {
      return { total: 1, cats: [rawCat({ _id: 'c1', favoriteTotal: 1 })] };
    }
    throw new Error(`unexpected action ${action}`);
  };
  return { callApi, calls };
}

test('listCats 工具输出无 location/fileId/照片原数组', async () => {
  const { callApi } = makeCallApi();
  const box = createToolbox({ callApi, config, search: async () => ({ results: [] }) });
  const out = await box.execute('listCats', { tab: 'xitucheng' });
  assert.strictEqual(out.ok, true);
  const text = JSON.stringify(out.data);
  for (const bad of ['location', 'cloud://', 'fileId', 'uploader', '西土城 · 学生食堂']) {
    assert.ok(!text.includes(bad), bad);
  }
  assert.strictEqual(out.data.count, 1);
  assert.strictEqual(out.data.cats[0].photos.count, 1);
});

test('getCat 使用 payload.id；待审猫返回 not_found', async () => {
  const { callApi, calls } = makeCallApi();
  const box = createToolbox({ callApi, config, search: async () => ({ results: [] }) });
  const ok = await box.execute('getCat', { id: 'c1' });
  assert.strictEqual(ok.ok, true);
  assert.deepStrictEqual(calls[0].payload, { id: 'c1' });
  const bad = await box.execute('getCat', { id: 'pending' });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.error, 'not_found');
});

test('getComments 去昵称/userId', async () => {
  const { callApi } = makeCallApi();
  const box = createToolbox({ callApi, config, search: async () => ({ results: [] }) });
  const out = await box.execute('getComments', { catId: 'c1' });
  const text = JSON.stringify(out.data);
  assert.ok(!text.includes('小鱼干'));
  assert.ok(!text.includes('nickname'));
  assert.ok(text.includes('可爱'));
});

test('本人工具带 token 调用（服务端按 token 派生用户，无 userId 参数）', async () => {
  const { callApi, calls } = makeCallApi();
  const box = createToolbox({ callApi, config, search: async () => ({ results: [] }) });
  await box.execute('getMyFavorites', {});
  await box.execute('getMyLikes', {});
  assert.ok(calls.find((c) => c.action === 'listFavorites').token === true);
  assert.ok(calls.filter((c) => c.action === 'listCats' && c.token).length === 2);
  assert.ok(!('userId' in calls.find((c) => c.action === 'listFavorites').payload));
});

test('webSearch 失败降级为 unavailable，不编造来源', async () => {
  const { callApi } = makeCallApi();
  const searchConfig = normalizeConfig({
    providers: [
      { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', apiKey: 'test-key' },
    ],
    search: {
      enabled: true,
      provider: 'zhipu',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      apiKey: 'search-key',
    },
  });
  let searchCalls = 0;
  const box = createToolbox({
    callApi,
    config: searchConfig,
    search: {
      async searchWeb() {
        searchCalls += 1;
        throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503);
      },
    },
  });
  const out = await box.execute('webSearch', { query: '布偶猫稀有吗' });
  assert.strictEqual(searchCalls, 1);
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.data.unavailable, true);
  assert.deepStrictEqual(out.data.results, []);
  assert.deepStrictEqual(box.sources, []);
  assert.strictEqual(box.searchFailed, true);
});

test('getBreedCatalog 返回 40 项', async () => {
  const { callApi } = makeCallApi();
  const box = createToolbox({ callApi, config, search: async () => ({ results: [] }) });
  const out = await box.execute('getBreedCatalog', {});
  assert.strictEqual(out.data.total, 40);
  assert.strictEqual(out.data.breeds.length, 40);
});

test('未知工具/非法参数不抛给调用方', async () => {
  const { callApi } = makeCallApi();
  const box = createToolbox({ callApi, config, search: async () => ({ results: [] }) });
  const out = await box.execute('dropDatabase', {});
  assert.strictEqual(out.ok, false);
});
