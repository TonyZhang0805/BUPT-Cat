// 性格标签注册表（扩展接口）
//
// 加新标签只需四步，不用改页面逻辑：
//   1) 在 TAG_DEFS 追加 { key, labelKey }
//   2) 两份 i18n（i18n/zh-Hans.js、i18n/en.js）各加一条 tag.<key>
//   3) 服务端白名单 cloudfunctions/api/lib/seed-data.js 的 TAG_KEYS 同步加同一个 key
//   4) 跑 node scripts/check-tags.js 确认三处一致（CI 也会跑）
//
// 顺序 = 表单里的显示顺序（按「对人 / 情绪与安全 / 活跃 / 探索食欲」分组，每行 4 个）。
// 每只猫最多选 MAX_TAGS 个；原始 5 个 key 永不改名/删除，老数据零迁移。

const { t } = require('./i18n');

const MAX_TAGS = 4;

const TAG_DEFS = [
  { key: 'friendly', labelKey: 'tag.friendly' },
  { key: 'clingy', labelKey: 'tag.clingy' },
  { key: 'aloof', labelKey: 'tag.aloof' },
  { key: 'shy', labelKey: 'tag.shy' },
  { key: 'fearful', labelKey: 'tag.fearful' },
  { key: 'gentle', labelKey: 'tag.gentle' },
  { key: 'nervous', labelKey: 'tag.nervous' },
  { key: 'grumpy', labelKey: 'tag.grumpy' },
  { key: 'playful', labelKey: 'tag.playful' },
  { key: 'lazy', labelKey: 'tag.lazy' },
  { key: 'curious', labelKey: 'tag.curious' },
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

module.exports = { TAG_DEFS, TAG_KEYS, MAX_TAGS, labelKeyFor, tagLabel, tagOptions };
