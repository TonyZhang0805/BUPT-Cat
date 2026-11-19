'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { normalizeConfig, DEFAULT_CONFIG } = require('../config');

function provider(over) {
  return Object.assign(
    {
      id: 'primary',
      type: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'test-key',
      supportsTools: true,
      supportsStreaming: true,
      thinking: 'disabled',
    },
    over || {}
  );
}

test('normalizeConfig 接受合法 provider 并应用默认阈值', () => {
  const cfg = normalizeConfig({ _id: 'main', providers: [provider()] });
  assert.strictEqual(cfg.providers.length, 1);
  assert.strictEqual(cfg.providers[0].model, 'deepseek-flash');
  assert.strictEqual(cfg.providers[0].thinking, 'disabled');
  assert.strictEqual(cfg.agent.maxSteps, 3);
  assert.strictEqual(cfg.limits.userPerDay, 300);
  assert.strictEqual(cfg.limits.globalPerDay, 1000);
  assert.strictEqual(cfg.transport, 'sse');
});

test('缺 provider / 缺 key / 非 https 一律 fail-closed AI_NOT_CONFIGURED', () => {
  for (const doc of [
    {},
    { providers: [] },
    { providers: [provider({ apiKey: '' })] },
    { providers: [provider({ baseUrl: 'http://api.deepseek.com/v1' })] },
    { providers: [provider({ model: '' })] },
  ]) {
    assert.throws(
      () => normalizeConfig(doc),
      (e) => e.code === 'AI_NOT_CONFIGURED' && e.httpStatus === 503,
      JSON.stringify(doc)
    );
  }
});

test('搜索缺 key 只禁用联网，不影响模型问答', () => {
  const cfg = normalizeConfig({
    providers: [provider()],
    search: { enabled: true, provider: 'zhipu', apiKey: '', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  });
  assert.strictEqual(cfg.search.enabled, false);
  assert.strictEqual(cfg.search.provider, 'none');
  assert.strictEqual(cfg.providers.length, 1);
});

test('非法搜索 provider 归一成 none；transport=json 保留', () => {
  const cfg = normalizeConfig({
    transport: 'json',
    providers: [provider()],
    search: { enabled: true, provider: 'unknown', apiKey: 'x' },
  });
  assert.strictEqual(cfg.search.provider, 'none');
  assert.strictEqual(cfg.transport, 'json');
});

test('provider 顺序保留（fallback）', () => {
  const cfg = normalizeConfig({
    providers: [provider(), provider({ id: 'backup', model: 'deepseek-chat' })],
  });
  assert.deepStrictEqual(
    cfg.providers.map((p) => p.id),
    ['primary', 'backup']
  );
  assert.strictEqual(DEFAULT_CONFIG.providers[0].model, 'deepseek-flash');
});
