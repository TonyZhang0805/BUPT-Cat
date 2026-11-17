'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// index.js 顶部 require('wx-server-sdk')，本地测试没装依赖，不能直接 require；
// 这里静态检查 ACTIONS 表，保证新 action 都注册且 auth 标注正确（PRD §5.1）。
const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

function actionDef(name) {
  const re = new RegExp(`${name}:\\s*\\{\\s*auth:\\s*([^,]+?),\\s*run:\\s*([^}]+?)\\s*\\}`);
  const match = SRC.match(re);
  assert.ok(match, `index.js ACTIONS 缺少 ${name}`);
  return { auth: match[1].trim().replace(/^['"]|['"]$/g, ''), run: match[2].trim() };
}

test('index.js：v2 新增 7 个 action 全部注册（PRD §5.1 表）', () => {
  const expected = {
    favorite: { auth: 'true', run: 'favorites.favorite' },
    unfavorite: { auth: 'true', run: 'favorites.unfavorite' },
    listFavorites: { auth: 'true', run: 'favorites.listFavorites' },
    listCatOptions: { auth: 'optional', run: 'cats.listCatOptions' },
    getStats: { auth: 'false', run: 'stats.getStats' },
    getAiSnapshot: { auth: 'false', run: 'ai.getAiSnapshot' },
    ensureCollections: { auth: 'true', run: 'maintenance.ensureCollections' },
  };
  for (const name of Object.keys(expected)) {
    assert.deepEqual(actionDef(name), expected[name], `${name} 的 auth/run 不符合 PRD`);
  }
});

test('index.js：收藏/关系/看板 handler 模块均可加载且导出函数（不依赖 wx-server-sdk）', () => {
  const favorites = require('../handlers/favorites');
  const stats = require('../handlers/stats');
  const ai = require('../handlers/ai');
  const maintenance = require('../handlers/maintenance');
  for (const fn of [favorites.favorite, favorites.unfavorite, favorites.listFavorites]) {
    assert.equal(typeof fn, 'function');
  }
  assert.equal(typeof stats.getStats, 'function');
  assert.equal(typeof ai.getAiSnapshot, 'function');
  assert.equal(typeof maintenance.ensureCollections, 'function');
});

test('index.js：aiAsk 仍是占位（AI_NOT_CONFIGURED），本次不实现问答', () => {
  assert.ok(/aiAsk:\s*\{[\s\S]*?AI_NOT_CONFIGURED/.test(SRC));
});
