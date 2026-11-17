// 品种目录（F26）：40 项 = 田园 14 + 常见品种 24 + 混血 1 + 未知 1。
//
// 约定（与 PRD §3.1 / §5.2 一致）：
//   - 存库只存 key（字符串），「未知」存 null；界面文案统一走 t() 的 'breed.' 前缀，不硬编码中文。
//   - 云端 cloudfunctions/api/lib/breeds.js 与本文件的 key 集合必须完全一致，
//     由 scripts/check-breeds.js 校验（CI 门禁）。
//   - 「未知」不是 key：列表/详情不展示品种；只有筛选面板和表单选择器里会出现「未知」选项。
//
// 注意：动态 key 必须拼成变量再交给 t()，否则 scripts/check-i18n.js 的静态扫描会误判。
const { t } = require('./i18n');

const BREED_GROUPS = [
  {
    key: 'farm',
    nameKey: 'breed.group.farm',
    keys: [
      'lihua',
      'liwhite',
      'orange',
      'orange_white',
      'calico',
      'caili',
      'tortoiseshell',
      'tortie_white',
      'tuxedo',
      'black',
      'white',
      'lion',
      'jianzhou',
      'sparrow',
    ],
  },
  {
    key: 'pedigree',
    nameKey: 'breed.group.pedigree',
    keys: [
      'british_blue',
      'british_blue_white',
      'british_silver',
      'british_gold',
      'american_tabby',
      'american_cheese',
      'ragdoll',
      'siamese',
      'exotic',
      'persian',
      'chinchilla',
      'maine_coon',
      'scottish_fold',
      'russian_blue',
      'bombay',
      'bengal',
      'abyssinian',
      'devon_rex',
      'sphynx',
      'munchkin',
      'norwegian',
      'birman',
      'turkish_angora',
      'himalayan',
    ],
  },
  { key: 'mixed', nameKey: 'breed.group.mixed', keys: ['mixed'] },
  // 未知组只有一个选项，对应存库的 null
  { key: 'unknown', nameKey: 'breed.group.unknown', keys: [null] },
];

// 39 个非 null key（不含未知）
const BREED_KEYS = [];
BREED_GROUPS.forEach((group) => {
  group.keys.forEach((key) => {
    if (key) BREED_KEYS.push(key);
  });
});

const UNKNOWN_GROUP_INDEX = BREED_GROUPS.length - 1;

function labelOfKey(key) {
  if (!key) {
    const unknownKey = 'breed.unknown';
    return t(unknownKey);
  }
  const dictKey = 'breed.' + key;
  return t(dictKey);
}

// 单个品种的显示文案；未知（null/''/非法 key）返回空串，列表/详情据此隐藏品种行
function breedLabel(key) {
  if (!key) return '';
  if (BREED_KEYS.indexOf(key) < 0) return '';
  return labelOfKey(key);
}

function isValidBreed(key) {
  return key === null || key === undefined || BREED_KEYS.indexOf(key) >= 0;
}

function groupLabels() {
  return BREED_GROUPS.map((group) => t(group.nameKey));
}

// key → { groupIndex, keyIndex }；未知/非法都归到「未知」组
function positionOf(key) {
  if (key) {
    for (let g = 0; g < BREED_GROUPS.length; g += 1) {
      const index = BREED_GROUPS[g].keys.indexOf(key);
      if (index >= 0) return { groupIndex: g, keyIndex: index };
    }
  }
  return { groupIndex: UNKNOWN_GROUP_INDEX, keyIndex: 0 };
}

// multiSelector 的两列范围：[大类, 当前大类下的品种]
function pickerRange(groupIndex) {
  const groups = groupLabels();
  const group = BREED_GROUPS[groupIndex] || BREED_GROUPS[0];
  const keys = group.keys.map((key) => labelOfKey(key));
  return [groups, keys];
}

function pickerValueOf(key) {
  const pos = positionOf(key);
  return [pos.groupIndex, pos.keyIndex];
}

// multiSelector 确认后的 [大类下标, 品种下标] → 存库 key（未知组 → null）
function keyFromPicker(groupIndex, keyIndex) {
  const group = BREED_GROUPS[groupIndex] || BREED_GROUPS[0];
  const key = group.keys[keyIndex];
  return key || null;
}

// 筛选面板用的分组结构（含「未知」一项，value 用 sentinel 由 utils/filter.js 解释）
function filterGroups() {
  return BREED_GROUPS.map((group, groupIndex) => ({
    key: group.key,
    label: t(group.nameKey),
    options: group.keys.map((key, keyIndex) => ({
      value: key || '',
      label: labelOfKey(key),
      groupIndex,
      keyIndex,
    })),
  }));
}

module.exports = {
  BREED_GROUPS,
  BREED_KEYS,
  breedLabel,
  isValidBreed,
  groupLabels,
  positionOf,
  pickerRange,
  pickerValueOf,
  keyFromPicker,
  filterGroups,
};
