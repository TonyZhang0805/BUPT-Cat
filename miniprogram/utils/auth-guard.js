// 登录门禁：AI 与数据 tab 必须登录；主动退出（skipAutoLogin）后所有 tab 都回登录页。
const { getToken } = require('./api');

function isExplicitGuest() {
  try {
    return wx.getStorageSync('skipAutoLogin') === '1';
  } catch (e) {
    return false;
  }
}

function redirectToLogin() {
  wx.reLaunch({
    url: '/pages/login/index',
    fail() {
      /* 登录页异常时保持当前页，避免死循环 */
    },
  });
}

// 需要登录才能进入的页面（AI / 数据 tab、AI 对话页）
function requireLogin() {
  if (getToken()) return true;
  redirectToLogin();
  return false;
}

// 首页：首次启动允许静默登录；主动退出后不允许再进 tab 页
function checkTabAuth() {
  if (getToken()) return true;
  if (isExplicitGuest()) {
    redirectToLogin();
    return false;
  }
  return true;
}

module.exports = { isExplicitGuest, redirectToLogin, requireLogin, checkTabAuth };
