// 未登录时的页面入口控制（owner 2026-11-18）：
// - 「我的」tab 页在未登录时标题显示「登录」，并隐藏底部 tabBar，避免不登录也能切走；
// - 登录页在未登录时隐藏左上角返回箭头（登录是唯一出口），登录后才允许返回。
// 纯函数，便于单测；真正隐藏 tabBar 的 wx 调用在 utils/tabbar.js。

// 「我的」页面导航标题：已登录「我的」，未登录「登录」
function meNavTitleKey(loggedIn) {
  return loggedIn ? 'me.title' : 'login.title';
}

// 未登录时是否应该隐藏底部 tabBar（「我的」页 / 登录页）
function shouldHideTabBar(loggedIn) {
  return !loggedIn;
}

// 登录页左上角返回箭头：只有已登录（异常进入登录页）才显示
function shouldShowBackOnLogin(loggedIn) {
  return !!loggedIn;
}

module.exports = { meNavTitleKey, shouldHideTabBar, shouldShowBackOnLogin };
