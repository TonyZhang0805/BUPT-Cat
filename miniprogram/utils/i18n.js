// 语言与文案：唯一真源是 app.globalData.lang，其次 storage.lang，最后系统语言。
const dicts = {
  'zh-Hans': require('../i18n/zh-Hans'),
  en: require('../i18n/en'),
};

const SOURCE = 'zh-Hans';
const LANGS = ['zh-Hans', 'en'];

let current = null;
const misses = [];

function normalize(language) {
  return /^zh/i.test(String(language || '')) ? 'zh-Hans' : 'en';
}

function pageApp() {
  try {
    return typeof getApp === 'function' ? getApp() : null;
  } catch (e) {
    return null;
  }
}

function readSaved() {
  try {
    const saved = wx.getStorageSync('lang');
    return LANGS.indexOf(saved) >= 0 ? saved : null;
  } catch (e) {
    return null;
  }
}

function systemLang() {
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
    return normalize(info && info.language);
  } catch (e) {
    return SOURCE;
  }
}

function getLang() {
  const app = pageApp();
  if (app && app.globalData && LANGS.indexOf(app.globalData.lang) >= 0) return app.globalData.lang;
  if (current) return current;
  return readSaved() || systemLang();
}

function setLang(lang) {
  const next = LANGS.indexOf(lang) >= 0 ? lang : SOURCE;
  current = next;
  try {
    wx.setStorageSync('lang', next);
  } catch (e) {
    /* storage 不可用时只影响下次启动 */
  }
  const app = pageApp();
  if (app && app.globalData) app.globalData.lang = next;
}

function toggleLang() {
  const next = getLang() === 'en' ? SOURCE : 'en';
  setLang(next);
  refreshLang();
  return next;
}

function interpolate(tpl, params) {
  if (!params) return tpl;
  return String(tpl).replace(/\{(\w+)\}/g, (whole, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
  );
}

function recordMiss(key) {
  misses.push(key);
  console.error('[i18n] missing ' + key);
  const app = pageApp();
  if (app && app.globalData) {
    if (!Array.isArray(app.globalData.i18nMisses)) app.globalData.i18nMisses = [];
    app.globalData.i18nMisses.push(key);
  }
}

function translate(lang, key, params) {
  const dict = dicts[lang] || dicts[SOURCE];
  const tpl = dict[key] !== undefined ? dict[key] : dicts[SOURCE][key];
  if (tpl === undefined) {
    recordMiss(key);
    return key;
  }
  return interpolate(tpl, params);
}

function t(key, params) {
  return translate(getLang(), key, params);
}

// 切换语言后让所有存活页面立即重渲染（页面实现 refreshLang()）
function refreshLang() {
  try {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    (pages || []).forEach((page) => {
      if (page && typeof page.refreshLang === 'function') page.refreshLang();
    });
  } catch (e) {
    console.error('[i18n] refreshLang failed', e);
  }
}

module.exports = {
  t,
  translate,
  getLang,
  setLang,
  toggleLang,
  refreshLang,
  getMisses: () => misses.slice(),
  resetMisses: () => {
    misses.length = 0;
  },
  LANGS,
  SOURCE,
};
