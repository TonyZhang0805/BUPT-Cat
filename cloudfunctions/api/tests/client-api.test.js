'use strict';

// 客户端云函数调用：业务错误透传、网络/超时归一，避免页面永远停在「加载中」。
const test = require('node:test');
const assert = require('node:assert');

const api = require('../../../miniprogram/utils/api');

function installWx(callFunction) {
  global.wx = {
    getStorageSync: () => 'token-abc',
    setStorageSync: () => {},
    removeStorageSync: () => {},
    cloud: { callFunction },
  };
}

test('callApi：成功时返回 data，并带上 action/token', async () => {
  let seen = null;
  installWx((args) => {
    seen = args;
    return Promise.resolve({ result: { ok: true, data: { value: 1 } } });
  });
  const out = await api.callApi('ping', { a: 1 });
  assert.deepEqual(out, { value: 1 });
  assert.equal(seen.name, 'api');
  assert.equal(seen.data.action, 'ping');
  assert.equal(seen.data.token, 'token-abc');
});

test('callApi：业务错误按 code/msgKey 抛出', async () => {
  installWx(() => Promise.resolve({ result: { ok: false, code: 'VALIDATION', msgKey: 'err.photo.replaceOnly' } }));
  await assert.rejects(
    () => api.callApi('updateMySubmission'),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.photo.replaceOnly'
  );
});

test('callApi：网络失败归一为 err.network', async () => {
  installWx(() => Promise.reject(new Error('network down')));
  await assert.rejects(
    () => api.callApi('ping'),
    (e) => e.code === 'NETWORK' && e.msgKey === 'err.network'
  );
});

test('callApi：云函数一直不返回时按超时处理（可重试），不会永久转圈', async () => {
  installWx(() => new Promise(() => {}));
  const started = Date.now();
  await assert.rejects(
    () => api.callApi('submitCat', {}, { timeoutMs: 30 }),
    (e) => e.code === 'NETWORK' && e.msgKey === 'err.network'
  );
  assert.ok(Date.now() - started < 2000);
});

test('callApi：UNAUTHORIZED 默认清 token、清 globalData.user 并跳登录页', async () => {
  let relaunched = 0;
  let removed = 0;
  installWx(() => Promise.resolve({ result: { ok: false, code: 'UNAUTHORIZED' } }));
  global.wx.reLaunch = () => {
    relaunched += 1;
  };
  global.wx.removeStorageSync = () => {
    removed += 1;
  };
  const app = { globalData: { user: { _id: 'u1' } } };
  global.getApp = () => app;
  await assert.rejects(() => api.callApi('getMe'), (e) => e.code === 'UNAUTHORIZED');
  assert.equal(removed, 1, '旧 token 必须清掉');
  assert.equal(relaunched, 1, '应跳登录页');
  assert.equal(app.globalData.user, null, '旧身份不能留在 globalData');
  delete global.getApp;
});

test('callApi：suppressAuthRedirect 时由调用方处理，不跳登录页也不清 token', async () => {
  let relaunched = 0;
  let removed = 0;
  installWx(() => Promise.resolve({ result: { ok: false, code: 'UNAUTHORIZED' } }));
  global.wx.reLaunch = () => {
    relaunched += 1;
  };
  global.wx.removeStorageSync = () => {
    removed += 1;
  };
  await assert.rejects(
    () => api.callApi('getMe', undefined, { suppressAuthRedirect: true }),
    (e) => e.code === 'UNAUTHORIZED'
  );
  assert.equal(relaunched, 0);
  assert.equal(removed, 0);
});
