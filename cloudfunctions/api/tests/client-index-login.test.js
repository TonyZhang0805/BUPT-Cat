'use strict';

// 首页静默登录回归（复查修复）：
// 只有「无 token / token 失效（UNAUTHORIZED）」才允许走微信静默登录；
// 网络/服务异常时必须保留原 token，不能静默换成另一个账号。
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const PAGE_PATH = path.resolve(__dirname, '../../../miniprogram/pages/index/index.js');

function loadPage() {
  let config = null;
  const storage = {};
  const calls = [];
  global.Page = (pageConfig) => {
    config = pageConfig;
  };
  const app = { globalData: { user: null, lang: 'zh-Hans' } };
  global.getApp = () => app;
  global.getCurrentPages = () => [];
  global.wx = {
    getStorageSync: (key) => (key in storage ? storage[key] : ''),
    setStorageSync: (key, value) => {
      storage[key] = value;
    },
    removeStorageSync: (key) => {
      delete storage[key];
    },
    getAppBaseInfo: () => ({ language: 'zh_CN' }),
    showToast: () => {},
    showModal: () => {},
    reLaunch: () => {},
    navigateTo: () => {},
    stopPullDownRefresh: () => {},
    cloud: {
      callFunction: async ({ data }) => {
        calls.push(data.action);
        if (data.action === 'getMe') return { result: { ok: false, code: 'NETWORK', msgKey: 'err.network' } };
        if (data.action === 'login') return { result: { ok: true, data: { token: 'wechat-new-token', user: { _id: 'wechat-user' } } } };
        return { result: { ok: true, data: {} } };
      },
    },
  };
  delete require.cache[require.resolve(PAGE_PATH)];
  require(PAGE_PATH);
  const page = Object.assign({}, config);
  page.data = JSON.parse(JSON.stringify(config.data));
  page.setData = function setData(patch) {
    Object.keys(patch).forEach((key) => {
      this.data[key] = patch[key];
    });
  };
  page.selectComponent = () => null;
  return { page, storage, calls, app };
}

test('ensureLogin：getMe 网络失败时保留原 token，不静默换号', async () => {
  const { page, storage, calls, app } = loadPage();
  storage.token = 'owner-token';
  app.globalData.user = { _id: 'pwd-user' };
  await page.ensureLogin();
  assert.deepEqual(calls, ['getMe'], '网络错误不能继续走微信 login');
  assert.equal(storage.token, 'owner-token', '原 token 必须保留');
  assert.equal(app.globalData.user._id, 'pwd-user', '原身份必须保留');
});

test('ensureLogin：getMe 返回 UNAUTHORIZED 时才清 token 并静默登录', async () => {
  const { page, storage, calls, app } = loadPage();
  storage.token = 'expired-token';
  global.wx.cloud.callFunction = async ({ data }) => {
    calls.push(data.action);
    if (data.action === 'getMe') return { result: { ok: false, code: 'UNAUTHORIZED', msgKey: 'err.UNAUTHORIZED' } };
    if (data.action === 'login') return { result: { ok: true, data: { token: 'wechat-new-token', user: { _id: 'wechat-user' } } } };
    return { result: { ok: true, data: {} } };
  };
  await page.ensureLogin();
  assert.deepEqual(calls, ['getMe', 'login']);
  assert.equal(storage.token, 'wechat-new-token');
  assert.equal(app.globalData.user._id, 'wechat-user');
});

test('ensureLogin：没有 token 时直接走微信登录', async () => {
  const { page, calls } = loadPage();
  await page.ensureLogin();
  assert.deepEqual(calls, ['login']);
});
