'use strict';

const test = require('node:test');
const assert = require('node:assert');

function setup(storage) {
  const relaunches = [];
  global.wx = {
    getStorageSync(key) {
      return storage[key] || '';
    },
    setStorageSync(key, value) {
      storage[key] = value;
    },
    removeStorageSync(key) {
      delete storage[key];
    },
    reLaunch(opts) {
      relaunches.push(opts.url);
    },
  };
  delete require.cache[require.resolve('../../../miniprogram/utils/auth-guard')];
  const guard = require('../../../miniprogram/utils/auth-guard');
  return { guard, relaunches };
}

test('有 token 时 requireLogin 放行且不跳转', () => {
  const { guard, relaunches } = setup({ token: 't1' });
  assert.strictEqual(guard.requireLogin(), true);
  assert.deepStrictEqual(relaunches, []);
});

test('无 token 时 requireLogin 跳登录页', () => {
  const { guard, relaunches } = setup({});
  assert.strictEqual(guard.requireLogin(), false);
  assert.deepStrictEqual(relaunches, ['/pages/login/index']);
});

test('首页：无 token 首次启动允许静默登录；主动退出后回登录页', () => {
  const first = setup({});
  assert.strictEqual(first.guard.checkTabAuth(), true);
  assert.deepStrictEqual(first.relaunches, []);

  const guest = setup({ skipAutoLogin: '1' });
  assert.strictEqual(guest.guard.checkTabAuth(), false);
  assert.deepStrictEqual(guest.relaunches, ['/pages/login/index']);

  const logged = setup({ token: 't1', skipAutoLogin: '1' });
  assert.strictEqual(logged.guard.checkTabAuth(), true);
  assert.deepStrictEqual(logged.relaunches, []);
});
