// 性格标签注册表（扩展接口）
//
// 加新标签只需三步，不用改页面逻辑：
//   1) 在 TAG_DEFS 追加 { key, labelKey }
//   2) 两份 i18n（i18n/zh-Hans.js、i18n/en.js）各加一条 tag.<key>
//   3) 服务端白名单 cloudfunctions/api/lib/seed-data.js 的 TAG_KEYS 同步加同一个 key
//
// 顺序 = 表单里的显示顺序；目前固定这 5 个，标签集合待后续与 owner 讨论。

const { t } = require('./i18n');

const TAG_DEFS = [
  { key: 'gentle', labelKey: 'tag.gentle' },
  { key: 'nervous', labelKey: 'tag.nervous' },
  { key: 'friendly', labelKey: 'tag.friendly' },
  { key: 'shy', labelKey: 'tag.shy' },
  { key: 'foodie', labelKey: 'tag.foodie' },
];

const TAG_KEYS = TAG_DEFS.map((def) => def.key);

function labelKeyFor(key) {
  const def = TAG_DEFS.filter((d) => d.key === key)[0];
  return def ? def.labelKey : null;
}

// 单个标签的显示文案；未注册的 key 原样返回（老数据不崩）
function tagLabel(key) {
  const labelKey = labelKeyFor(key);
  return labelKey ? t(labelKey) : key;
}

// 表单用的可点选项：active 表示已选中
function tagOptions(selectedKeys) {
  const picked = Array.isArray(selectedKeys) ? selectedKeys : [];
  return TAG_DEFS.map((def) => ({
    key: def.key,
    label: t(def.labelKey),
    active: picked.indexOf(def.key) >= 0,
  }));
}

module.exports = { TAG_DEFS, TAG_KEYS, labelKeyFor, tagLabel, tagOptions };
