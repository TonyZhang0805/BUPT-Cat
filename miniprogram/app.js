// app.js
const i18n = require('./utils/i18n');

App({
  globalData: {
    // 云开发环境 ID
    env: 'cloud1-d1gyl87gyfa4f8a64',
    // 语言唯一真源：i18n.getLang() 优先读这里
    lang: null,
    // 缺 key 记录：验收要求长度为 0
    i18nMisses: [],
  },

  onLaunch() {
    this.globalData.lang = i18n.getLang();
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true,
      });
    }
  },

  t(key, params) {
    return i18n.t(key, params);
  },
});
