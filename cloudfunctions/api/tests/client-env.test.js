'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = '../../../miniprogram/utils/env';

function loadEnv(wxMock) {
  global.wx = wxMock;
  delete require.cache[require.resolve(path)];
  return require(path);
}

test('env.js：develop→开发，trial/release→生产', () => {
  const { DEV_ENV, PROD_ENV } = loadEnv({ getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }) });
  assert.strictEqual(loadEnv({ getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }) }).getEnv(), DEV_ENV);
  assert.strictEqual(loadEnv({ getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } }) }).getEnv(), PROD_ENV);
  assert.strictEqual(loadEnv({ getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }) }).getEnv(), PROD_ENV);
  delete global.wx;
});

test('env.js：未知版本在 devtools 回退开发，真机回退生产', () => {
  const devtools = loadEnv({
    getAccountInfoSync: () => ({ miniProgram: {} }),
    getSystemInfoSync: () => ({ platform: 'devtools' }),
  });
  assert.strictEqual(devtools.getEnv(), devtools.DEV_ENV);

  const phone = loadEnv({
    getAccountInfoSync: () => ({ miniProgram: {} }),
    getSystemInfoSync: () => ({ platform: 'ios' }),
  });
  assert.strictEqual(phone.getEnv(), phone.PROD_ENV);
  delete global.wx;
});

test('env.js：getAccountInfoSync 抛错时 devtools 回退开发、真机回退生产', () => {
  const devtools = loadEnv({
    getAccountInfoSync: () => {
      throw new Error('not supported');
    },
    getSystemInfoSync: () => ({ platform: 'devtools' }),
  });
  assert.strictEqual(devtools.getEnv(), devtools.DEV_ENV);

  const phone = loadEnv({
    getAccountInfoSync: () => {
      throw new Error('not supported');
    },
    getSystemInfoSync: () => ({ platform: 'android' }),
  });
  assert.strictEqual(phone.getEnv(), phone.PROD_ENV);
  delete global.wx;
});
