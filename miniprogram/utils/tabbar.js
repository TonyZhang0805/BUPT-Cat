const { t } = require('./i18n');

// tabBar 文案是静态配置，切语言时用 setTabBarItem 动态刷新
// 顺序（PRD §3.6 / §6）：0 首页、1 数据、2 AI、3 我的
function updateTabBar() {
  if (typeof wx === 'undefined') return; // 纯 Node 单测环境没有 wx
  if (typeof wx.setTabBarItem !== 'function') return;
  try {
    wx.setTabBarItem({ index: 0, text: t('tab.home') });
    wx.setTabBarItem({ index: 1, text: t('tab.stats') });
    wx.setTabBarItem({ index: 2, text: t('tab.ai') });
    wx.setTabBarItem({ index: 3, text: t('me.title') });
  } catch (e) {
    /* 非 tabBar 页面调用会失败，忽略 */
  }
}

// 未登录时收起底部 tabBar、登录后恢复（owner 2026-11-18）。
// 在「我的」tab 页未登录、以及登录页调用；对非 tab 页 / 已隐藏等情况静默失败。
function syncTabBarVisibility(loggedIn) {
  if (typeof wx === 'undefined') return; // 纯 Node 单测环境没有 wx
  const api = loggedIn ? wx.showTabBar : wx.hideTabBar;
  if (typeof api !== 'function') return;
  try {
    api({ animation: false, fail: () => {} });
  } catch (e) {
    /* 非 tabBar 页面等场景忽略 */
  }
}

module.exports = { updateTabBar, syncTabBarVisibility };
