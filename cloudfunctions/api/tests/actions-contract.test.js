'use strict';

// ACTIONS 契约门禁（复查发现旧测试只覆盖 7 个 v2 action）：
// 1) index.js 的 action 表解析出来必须是唯一 action，关键 action 的 auth 级别正确；
// 2) 每个 run: module.fn 的 handler 函数真实存在（防改名/漏导出）；
// 3) 小程序里 callApi('字面量') 的 action 必须都在服务端表里（防动作改名后运行时才报错）。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const INDEX = path.join(ROOT, 'cloudfunctions/api/index.js');
const MINI = path.join(ROOT, 'miniprogram');

const src = fs.readFileSync(INDEX, 'utf8');
const actionRe = /^\s{2}([A-Za-z]\w*):\s*\{\s*auth:\s*(true|false|'optional')/gm;
const actions = new Map();
let m;
while ((m = actionRe.exec(src))) actions.set(m[1], m[2].replace(/'/g, ''));

const runRe = /run:\s*([A-Za-z]\w*)\.([A-Za-z]\w*)/g;
const runs = [];
while ((m = runRe.exec(src))) runs.push({ module: m[1], fn: m[2] });

const MODULE_FILES = {
  auth: 'handlers/auth.js',
  account: 'handlers/account.js',
  cats: 'handlers/cats.js',
  favorites: 'handlers/favorites.js',
  stats: 'handlers/stats.js',
  ai: 'handlers/ai.js',
  maintenance: 'handlers/maintenance.js',
  comments: 'handlers/comments.js',
  catsAdmin: 'handlers/cats-admin.js',
  photos: 'handlers/photos.js',
  admin: 'handlers/admin.js',
  seedHandlers: 'handlers/seed.js',
};

test('ACTIONS：action 唯一、数量合理，关键 action 的 auth 级别正确', () => {
  assert.ok(actions.size >= 50, `action 数量异常：${actions.size}`);
  const mustAuth = [
    'getMe', 'submitCat', 'updateCat', 'deleteCat', 'listPending', 'countPending',
    'approve', 'reject', 'approvePhoto', 'rejectPhoto', 'getPhotoReview', 'reviewPhotos',
    'listMySubmissions', 'getMySubmission', 'getMyPhotoSubmission', 'updateMySubmission',
    'deleteMySubmission', 'replaceMyPendingPhoto', 'uploadPhoto', 'setCover', 'deletePhoto',
    'deletePhotos', 'listUsers', 'setRole', 'transferOwner', 'updateConfig', 'updateContact',
    'ensureCollections', 'backfillPhotoMonths', 'seed', 'reset', 'deleteAccount', 'reconcileLikes', 'reconcileFavorites', 'cleanupDeletedCatComments',
  ];
  mustAuth.forEach((name) => assert.equal(actions.get(name), 'true', `${name} 必须 auth:true`));
  ['listCats', 'getCat', 'listCatOptions', 'listComments'].forEach((name) =>
    assert.equal(actions.get(name), 'optional', `${name} 必须是 optional 裁剪鉴权`)
  );
  ['ping', 'getConfig', 'login', 'register', 'loginByPassword', 'getStats', 'getAiSnapshot'].forEach((name) =>
    assert.equal(actions.get(name), 'false', `${name} 必须公开`)
  );
  assert.equal(new Set(actions.keys()).size, actions.size, 'action 名重复');
});

test('ACTIONS：run: module.fn 指向的 handler 函数都存在', () => {
  assert.ok(runs.length >= 45, `可解析的 run 数量异常：${runs.length}`);
  const cache = {};
  runs.forEach(({ module, fn }) => {
    const file = MODULE_FILES[module];
    assert.ok(file, `未知 handler 模块：${module}`);
    if (!cache[module]) cache[module] = require(path.join(ROOT, 'cloudfunctions/api', file));
    assert.equal(typeof cache[module][fn], 'function', `${module}.${fn} 不是已导出的函数`);
  });
});

test('客户端 callApi 字面量 action 都存在于 ACTIONS', () => {
  const clientActions = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'miniprogram_npm') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) {
        const text = fs.readFileSync(full, 'utf8');
        const re = /callApi\(\s*['"]([A-Za-z]\w*)['"]/g;
        let hit;
        while ((hit = re.exec(text))) clientActions.add(hit[1]);
      }
    }
  };
  walk(MINI);
  assert.ok(clientActions.size >= 30, `客户端 action 数量异常：${clientActions.size}`);
  clientActions.forEach((name) => assert.ok(actions.has(name), `客户端 action "${name}" 未在 ACTIONS 注册`));
});
