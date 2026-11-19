// 统一云函数调用：拼 action、带 token、把 {ok:false} 转成带 code/msgKey 的 Error。
// 另加调用超时兜底：云函数/网络异常时不会让页面永远停在「加载中」。
const { keyForResult } = require('./errors');
const { withTimeout } = require('./async');
const { getEnv } = require('./env');

const TOKEN_KEY = 'token';
const CALL_TIMEOUT_MS = 20 * 1000;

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
// options.suppressAuthRedirect：调用方自己处理（如首页静默登录），不要在这里跳登录页
function handleUnauthorized(err, options) {
  if (!err || err.code !== 'UNAUTHORIZED') return;
  if (options && options.suppressAuthRedirect) return;
  clearToken();
  // 旧身份不能继续留在 globalData：否则详情/照片墙的 isAdmin 判断会沿用过期角色
  const app = typeof getApp === 'function' ? getApp() : null;
  if (app && app.globalData) app.globalData.user = null;
  // 登录页自身触发的 UNAUTHORIZED 不能 reLaunch 自己，否则页面上的错误提示会被丢掉
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  const current = (pages && pages[pages.length - 1]) || null;
  if (current && current.route === 'pages/login/index') return;
  wx.reLaunch({
    url: '/pages/login/index',
    fail() {
      /* 登录页尚未就绪时不阻塞调用方 */
    },
  });
}

function networkError(cause) {
  const err = new Error('err.network');
  err.code = 'NETWORK';
  err.msgKey = 'err.network';
  err.cause = cause;
  return err;
}

// options.timeoutMs：仅测试/特殊场景需要覆盖默认超时
function callApi(action, payload, options) {
  const data = { action, token: getToken() };
  if (payload !== undefined) data.payload = payload;
  const timeoutMs = (options && options.timeoutMs) || CALL_TIMEOUT_MS;

  return withTimeout(
    wx.cloud.callFunction({ name: 'api', data, config: { env: getEnv() } }).then(
      (res) => {
        const result = (res && res.result) || {};
        if (result.ok) return result.data;

        const msgKey = keyForResult(result);
        const err = new Error(msgKey);
        err.code = result.code || 'VALIDATION';
        err.msgKey = msgKey;
        err.result = result;
        handleUnauthorized(err, options);
        throw err;
      },
      (e) => {
        throw networkError(e);
      }
    ),
    timeoutMs
  ).catch((e) => {
    // 服务端返回的业务错误原样抛出；超时/网络错误归一成 err.network
    if (e && e.code === 'TIMEOUT') throw networkError(e);
    throw e;
  });
}

module.exports = {
  callApi,
  getToken,
  setToken,
  clearToken,
  handleUnauthorized,
  TOKEN_KEY,
  CALL_TIMEOUT_MS,
};