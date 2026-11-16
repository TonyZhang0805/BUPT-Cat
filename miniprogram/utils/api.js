// 统一云函数调用：拼 action、带 token、把 {ok:false} 转成带 code/msgKey 的 Error。
const { keyForResult } = require('./errors');

const TOKEN_KEY = 'token';

function getToken() {
  try {
    return wx.getStorageSync(TOKEN_KEY) || '';
  } catch (e) {
    return '';
  }
}

function setToken(token) {
  try {
    if (token) wx.setStorageSync(TOKEN_KEY, token);
    else wx.removeStorageSync(TOKEN_KEY);
  } catch (e) {
    /* ignore */
  }
}

function clearToken() {
  setToken('');
}

// UNAUTHORIZED：清 token 并跳登录页（登录页由 Task 3 提供；不存在时静默失败）
function handleUnauthorized(err) {
  if (!err || err.code !== 'UNAUTHORIZED') return;
  clearToken();
  wx.reLaunch({
    url: '/pages/login/index',
    fail() {
      /* 登录页尚未就绪时不阻塞调用方 */
    },
  });
}

function callApi(action, payload) {
  const data = { action, token: getToken() };
  if (payload !== undefined) data.payload = payload;

  return wx.cloud.callFunction({ name: 'api', data }).then(
    (res) => {
      const result = (res && res.result) || {};
      if (result.ok) return result.data;

      const msgKey = keyForResult(result);
      const err = new Error(msgKey);
      err.code = result.code || 'VALIDATION';
      err.msgKey = msgKey;
      err.result = result;
      handleUnauthorized(err);
      throw err;
    },
    (e) => {
      const err = new Error('err.network');
      err.code = 'NETWORK';
      err.msgKey = 'err.network';
      err.cause = e;
      throw err;
    }
  );
}

module.exports = { callApi, getToken, setToken, clearToken, handleUnauthorized, TOKEN_KEY };
