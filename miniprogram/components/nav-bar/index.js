const { t, getLang, setLang, refreshLang } = require('../../utils/i18n');

// 自定义导航栏：状态栏撑高 + 与微信胶囊垂直居中对齐 + 右上角语言胶囊（排在微信胶囊左侧）
Component({
  properties: {
    titleKey: { type: String, value: '' },
    showBack: { type: Boolean, value: false },
    // navigateBack 失败（如当前页是首个页面）时的兜底页面
    backUrl: { type: String, value: '/pages/index/index' },
  },

  data: {
    statusBarHeight: 20,
    navBarHeight: 44,
    langRight: 16,
    title: '',
    langLabel: 'EN',
  },

  lifetimes: {
    attached() {
      this.computeLayout();
      this.refreshLang();
    },
  },

  methods: {
    computeLayout() {
      let statusBarHeight = 20;
      let windowWidth = 375;
      try {
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        statusBarHeight = info.statusBarHeight || statusBarHeight;
        windowWidth = info.windowWidth || windowWidth;
      } catch (e) {
        /* 用默认值 */
      }

      let menu = null;
      try {
        menu = wx.getMenuButtonBoundingClientRect();
      } catch (e) {
        menu = null;
      }

      let navBarHeight = 44;
      if (menu && menu.top && menu.height) {
        navBarHeight = (menu.top - statusBarHeight) * 2 + menu.height;
      }

      // 语言胶囊紧贴微信胶囊左侧 8px，永不重叠
      const langRight = menu && menu.left ? Math.max(8, windowWidth - menu.left + 8) : 16;

      this.setData({ statusBarHeight, navBarHeight, langRight });
    },

    // 由页面 refreshLang() 转发调用（组件不在 getCurrentPages 里）
    refreshLang() {
      const lang = getLang();
      this.setData({
        title: this.data.titleKey ? t(this.data.titleKey) : '',
        langLabel: lang === 'en' ? '中' : 'EN',
      });
    },

    onToggleLang() {
      const next = getLang() === 'en' ? 'zh-Hans' : 'en';
      setLang(next);
      this.triggerEvent('langchange', { lang: next });
      // 先刷新所有页面文案，再刷新自己（页面 refreshLang 会调回 nav-bar）
      refreshLang();
      this.refreshLang();
    },

    onBack() {
      if (getCurrentPages().length > 1) {
        wx.navigateBack({
          fail: () => this.backToFallback(),
        });
        return;
      }
      this.backToFallback();
    },

    backToFallback() {
      wx.reLaunch({ url: this.data.backUrl || '/pages/index/index' });
    },
  },
});
