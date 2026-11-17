// 筛选面板的文案/选项装配（首页 + 我的收藏共用）。
//
// 首页与收藏页要求「搜索、筛选、排序逻辑完全一样」，因此面板选项只在这里定义一次：
//   - 性别 / 绝育 / 领养 / 失踪 / 返回喵星：固定组；
//   - 品种：40 项按大类分组（由 utils/breeds.js 生成，未知存 null → 用 sentinel）。
// 页面只负责把 filters 状态存进 data，并把 buildFilterGroups(filters) 渲染出来。
const { t } = require('./i18n');
const { filterGroups: breedFilterGroups } = require('./breeds');
const filterUtil = require('./filter');

const SEX_FILTERS = [
  { value: 'male', labelKey: 'filter.male' },
  { value: 'female', labelKey: 'filter.female' },
  { value: 'unknown', labelKey: 'filter.sexUnknown' },
];
const BOOL_FILTERS = [
  { value: 'yes', labelKey: 'filter.yes' },
  { value: 'no', labelKey: 'filter.no' },
];

// 固定组：key 与 utils/filter.js 的 GROUPS 一一对应，顺序即面板展示顺序
const BOOL_GROUPS = [
  { key: 'neutered', titleKey: 'filter.neutered' },
  { key: 'adopted', titleKey: 'filter.adopted' },
  { key: 'missing', titleKey: 'filter.missing' },
  { key: 'catStar', titleKey: 'filter.catStar' },
];

function boolOptions(group, active) {
  return BOOL_FILTERS.map((item) => ({
    value: item.value,
    label: t(item.labelKey),
    active: (active[group] || []).indexOf(item.value) >= 0,
  }));
}

// 面板分组：性别 → 品种 → 绝育 → 领养 → 失踪 → 返回喵星
function buildFilterGroups(filters) {
  const active = filters || filterUtil.emptyFilters();
  const on = (group, value) => (active[group] || []).indexOf(value) >= 0;
  return [
    {
      key: 'sex',
      title: t('filter.sex'),
      options: SEX_FILTERS.map((item) => ({
        value: item.value,
        label: t(item.labelKey),
        active: on('sex', item.value),
      })),
    },
    {
      key: 'breed',
      title: t('filter.breed'),
      breedGroups: breedFilterGroups().map((group) => ({
        key: group.key,
        label: group.label,
        options: group.options.map((option) => {
          // 未知品种存 null，WXML 不能传 null → 用 sentinel
          const value = option.value || filterUtil.UNKNOWN_BREED;
          return { value, label: option.label, active: on('breed', value) };
        }),
      })),
      options: [],
    },
  ].concat(
    BOOL_GROUPS.map((group) => ({
      key: group.key,
      title: t(group.titleKey),
      options: boolOptions(group.key, active),
    }))
  );
}

module.exports = { buildFilterGroups, SEX_FILTERS, BOOL_FILTERS, BOOL_GROUPS };
