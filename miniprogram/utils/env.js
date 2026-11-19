// 云环境选择：AI 功能只在开发版指向新环境；体验版/正式版仍指向生产。
// DevTools 模拟器与「真机调试/预览」的 envVersion 是 develop，因此开发测试不会碰生产数据。
const PROD_ENV = 'cloud1-d1gyl87gyfa4f8a64';
const DEV_ENV = 'bupt-cat-ai-dev-d2flxvj1f4f2c53d';

function getEnv() {
  try {
    const info = typeof wx !== 'undefined' && wx.getAccountInfoSync ? wx.getAccountInfoSync() : null;
    const version = info && info.miniProgram && info.miniProgram.envVersion;
    if (version === 'develop') return DEV_ENV;
    if (version === 'trial' || version === 'release') return PROD_ENV;
    // 取不到明确版本时：开发者工具仍按开发环境，避免开发调试误写生产；
    // 真机/未知环境回退生产，保证最终版本不落到开发库。
    try {
      const sys = typeof wx !== 'undefined' && wx.getSystemInfoSync ? wx.getSystemInfoSync() : null;
      if (sys && sys.platform === 'devtools') return DEV_ENV;
    } catch (e) {
      /* ignore */
    }
  } catch (e) {
    /* 取环境信息失败：开发者工具仍按开发处理，真机按生产处理 */
    try {
      const sys = typeof wx !== 'undefined' && wx.getSystemInfoSync ? wx.getSystemInfoSync() : null;
      if (sys && sys.platform === 'devtools') return DEV_ENV;
    } catch (e2) {
      /* ignore */
    }
  }
  return PROD_ENV;
}

module.exports = { getEnv, PROD_ENV, DEV_ENV };
