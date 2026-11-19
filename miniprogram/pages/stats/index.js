const { t } = require('../../utils/i18n');
const { callApi } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { updateTabBar, syncTabBarVisibility } = require('../../utils/tabbar');
const { requireLogin } = require('../../utils/auth-guard');
const breedUtil = require('../../utils/breeds');

const SCOPES = ['all', 'xitucheng', 'shahe'];
const SCOPE_KEYS = { all: 'stats.scopeAll', xitucheng: 'tab.xitucheng', shahe: 'tab.shahe' };

function pct(n, d) {
  const num = Number(n) || 0;
  const den = Number(d) || 0;
  if (den <= 0) return 0;
  return Math.round((num / den) * 100);
}

function buildText() {
  return {
    title: t('stats.title'),
    scopeTabs: SCOPES.map((scope) => t(SCOPE_KEYS[scope])),
    overview: t('stats.overview'),
    total: t('stats.total'),
    existing: t('stats.existing'),
    adopted: t('stats.adopted'),
    missing: t('stats.missing'),
    catStar: t('stats.catStar'),
    neuter: t('stats.neuter'),
    neuterAll: t('stats.neuterAll'),
    neuterExisting: t('stats.neuterExisting'),
    adoption: t('stats.adoption'),
    gender: t('stats.gender'),
    genderUnknown: t('stats.genderUnknown'),
    month: t('stats.month'),
    monthNew: t('stats.monthNew'),
    monthAdopted: t('stats.monthAdopted'),
    monthNeutered: t('stats.monthNeutered'),
    monthMissing: t('stats.monthMissing'),
    monthCatStar: t('stats.monthCatStar'),
    breeds: t('stats.breeds'),
    empty: t('stats.empty'),
    loadFailed: t('stats.loadFailed'),
    retry: t('common.retry'),
    loading: t('common.loading'),
  };
}

// 服务端返回 → 渲染视图（所有百分比/宽度都在 JS 里算好，WXML 不做复杂表达式）
function buildView(stats) {
  const s = stats || {};
  const total = Number(s.total) || 0;
  const missing = Number(s.missing) || 0;
  const catStar = Number(s.catStar) || 0;
  const existing =
    typeof s.existing === 'number' ? s.existing : Math.max(0, total - missing - catStar);

  const neuter = s.neuter || {};
  const neuterAll = neuter.all || {};
  const neuterExisting = neuter.existing || {};
  const adoption = s.adoption || {};

  const bars = [
    {
      key: 'neuterAll',
      label: t('stats.neuterAll'),
      n: Number(neuterAll.n) || 0,
      d: typeof neuterAll.d === 'number' ? neuterAll.d : total,
      rate: neuterAll.rate,
      cls: 'bar-light',
    },
    {
      key: 'neuterExisting',
      label: t('stats.neuterExisting'),
      n: Number(neuterExisting.n) || 0,
      d: typeof neuterExisting.d === 'number' ? neuterExisting.d : existing,
      rate: neuterExisting.rate,
      cls: 'bar-deep',
    },
    {
      key: 'adoption',
      label: t('stats.adoption'),
      n: Number(adoption.n) || 0,
      d: typeof adoption.d === 'number' ? adoption.d : total,
      rate: adoption.rate,
      cls: 'bar-blue',
    },
  ].map((bar) => ({
    ...bar,
    pct: typeof bar.rate === 'number' ? bar.rate : pct(bar.n, bar.d),
  }));

  const gender = s.gender || {};
  const genderRows = [
    { key: 'male', label: t('filter.male'), icon: '/images/sex-male.png' },
    { key: 'female', label: t('filter.female'), icon: '/images/sex-female.png' },
    { key: 'unknown', label: t('stats.genderUnknown'), icon: '/images/sex-unknown.png' },
  ].map((row) => {
    const item = gender[row.key] || {};
    return {
      ...row,
      n: Number(item.n) || 0,
      pct: typeof item.pct === 'number' ? item.pct : 0,
    };
  });

  const month = s.month || {};
  const monthRows = [
    { key: 'new', label: t('stats.monthNew'), value: Number(month.new) || 0 },
    { key: 'adopted', label: t('stats.monthAdopted'), value: Number(month.adopted) || 0 },
    { key: 'neutered', label: t('stats.monthNeutered'), value: Number(month.neutered) || 0 },
    { key: 'missing', label: t('stats.monthMissing'), value: Number(month.missing) || 0 },
    { key: 'catStar', label: t('stats.monthCatStar'), value: Number(month.catStar) || 0 },
  ];

  // 品种分布：只显示数量 >0 且有名字的品种，按数量降序（未知不统计）
  const breeds = (s.breeds || [])
    .filter((item) => item && item.breed && Number(item.count) > 0)
    .map((item) => ({
      breed: item.breed,
      label: breedUtil.breedLabel(item.breed),
      count: Number(item.count),
    }))
    .filter((item) => !!item.label)
    .sort((a, b) => b.count - a.count);

  return {
    total,
    neuterBars: bars.filter((bar) => bar.key !== 'adoption'),
    adoptionBars: bars.filter((bar) => bar.key === 'adoption'),
    overview: [
      { key: 'total', label: t('stats.total'), value: total },
      { key: 'existing', label: t('stats.existing'), value: existing },
      { key: 'adopted', label: t('stats.adopted'), value: Number(s.adopted) || 0 },
      { key: 'missing', label: t('stats.missing'), value: missing },
      { key: 'catStar', label: t('stats.catStar'), value: catStar },
    ],
    bars,
    gender: genderRows,
    month: monthRows,
    breeds,
  };
}

Page({
  data: {
    txt: {},
    scope: 'all',
    scopeTabs: [],
    stats: null,
    view: null,
    loading: false,
    error: '',
    isEmpty: false,
  },

  onLoad() {
    this.refreshLang();
    this.load();
  },

  // tab 页：从别的 tab 切回来时刷新文案与数据
  onShow() {
    if (!requireLogin()) return;
    // tab 页始终显示底部 tabBar（防止从「我的」未登录态收起后残留）
    syncTabBarVisibility(true);
    if (this.loadedOnce) {
      this.refreshLang();
      this.load();
    }
    this.loadedOnce = true;
  },

  refreshLang() {
    this.setData({
      txt: buildText(),
      scopeTabs: SCOPES.map((scope) => ({
        key: scope,
        label: t(SCOPE_KEYS[scope]),
        active: this.data.scope === scope,
      })),
      view: this.data.stats ? buildView(this.data.stats) : null,
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    // 数据是 tab 页：切语言后同步 tabBar 文案
    updateTabBar();
  },

  async load() {
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    this.setData({ loading: true, error: '' });
    try {
      const stats = await callApi('getStats', { campus: this.data.scope });
      if (seq !== this.loadSeq) return;
      const total = Number(stats && stats.total) || 0;
      this.setData({
        stats,
        view: buildView(stats),
        loading: false,
        isEmpty: total === 0,
      });
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.setData({ loading: false, error: t(keyForError(e)) });
    }
  },

  onScopeTap(e) {
    const scope = e.currentTarget.dataset.scope;
    if (!scope || scope === this.data.scope) return;
    this.setData({
      scope,
      scopeTabs: SCOPES.map((item) => ({
        key: item,
        label: t(SCOPE_KEYS[item]),
        active: item === scope,
      })),
    });
    this.load();
  },

  onRetry() {
    this.load();
  },

  async onPullDownRefresh() {
    try {
      this.refreshLang();
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
