// app.js
const i18n = require('./utils/i18n');
const { getEnv } = require('./utils/env');

App({
  globalData: {
    // 云开发环境 ID：开发版走 AI 新环境，体验版/正式版走生产（见 utils/env.js）
    env: getEnv(),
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
      // 已登录时静默预热云函数：减少第一次提交/上传时的冷启动等待（失败无所谓）
      try {
        if (wx.getStorageSync('token')) {
          require('./utils/api')
            .callApi('ping')
            .catch(() => {});
        }
      } catch (e) {
        /* 预热失败不影响启动 */
      }
    }
  },

  t(key, params) {
    return i18n.t(key, params);
  },
});
