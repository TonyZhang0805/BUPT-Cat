const { t } = require('./i18n');

// tabBar 文案是静态配置，切语言时用 setTabBarItem 动态刷新
// 顺序（PRD §3.6 / §6）：0 首页、1 数据、2 我的
function updateTabBar() {
  if (typeof wx.setTabBarItem !== 'function') return;
  try {
    wx.setTabBarItem({ index: 0, text: t('tab.home') });
    wx.setTabBarItem({ index: 1, text: t('tab.stats') });
    wx.setTabBarItem({ index: 2, text: t('me.title') });
  } catch (e) {
    /* 非 tabBar 页面调用会失败，忽略 */
  }
}

module.exports = { updateTabBar };
