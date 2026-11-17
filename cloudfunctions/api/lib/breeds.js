'use strict';

// 品种注册表（PRD §3.1 F26）。
// 存 key，翻译在客户端；「未知」存 null，任何界面都不展示；mixed=混血 正常展示。
//
// 与小程序端 miniprogram/utils/breeds.js 的 key 集合必须完全一致，
// 由 scripts/check-breeds.js 校验（本文件只依赖 node 内置能力，可被脚本直接 require）。

const NATIVE_BREEDS = [
  'lihua', // 狸花猫
  'liwhite', // 狸白
  'orange', // 橘猫
  'orange_white', // 橘白
  'calico', // 三花
  'caili', // 彩狸
  'tortoiseshell', // 玳瑁
  'tortie_white', // 玳瑁加白
  'tuxedo', // 奶牛
  'black', // 黑猫
  'white', // 白猫
  'lion', // 山东狮子猫
  'jianzhou', // 四川简州猫
  'sparrow', // 雀猫（麻猫）
];

const COMMON_BREEDS = [
  'british_blue', // 英短·蓝猫
  'british_blue_white', // 英短·蓝白
  'british_silver', // 英短·银渐层
  'british_gold', // 英短·金渐层
  'american_tabby', // 美短·虎斑
  'american_cheese', // 美短·起司
  'ragdoll', // 布偶
  'siamese', // 暹罗
  'exotic', // 加菲（异国短毛）
  'persian', // 波斯
  'chinchilla', // 金吉拉
  'maine_coon', // 缅因
  'scottish_fold', // 苏格兰折耳
  'russian_blue', // 俄罗斯蓝猫
  'bombay', // 孟买
  'bengal', // 孟加拉豹猫
  'abyssinian', // 阿比西尼亚
  'devon_rex', // 德文卷毛
  'sphynx', // 斯芬克斯无毛
  'munchkin', // 曼基康矮脚
  'norwegian', // 挪威森林
  'birman', // 伯曼
  'turkish_angora', // 土耳其安哥拉
  'himalayan', // 喜马拉雅
];

const MIXED_BREEDS = ['mixed']; // 混血（串串）

// 分组顺序即客户端选择器的大类顺序；「未知」是 null，不占 key。
// 分组 key 与小程序端 utils/breeds.js 保持一致（farm / pedigree / mixed）；
// 「未知」不是 key（存 null）。
const BREED_GROUPS = [
  { key: 'farm', breeds: NATIVE_BREEDS },
  { key: 'pedigree', breeds: COMMON_BREEDS },
  { key: 'mixed', breeds: MIXED_BREEDS },
];

// 39 个非 null key（14 田园 + 24 常见 + 1 混血）。
const BREED_KEYS = BREED_GROUPS.reduce((acc, group) => acc.concat(group.breeds), []);

// 校验客户端提交的品种值：null（未知）或注册表内的 key。
// 注意 undefined 表示「本次不修改」，由调用方先判断 hasOwnProperty，不在这里当合法值。
function isValidBreed(value) {
  if (value === null) return true;
  return typeof value === 'string' && BREED_KEYS.indexOf(value) >= 0;
}

// 展示/种子数据用：非法或未知一律归一成 null（未知不展示）
function normalizeBreed(value) {
  return isValidBreed(value) && value !== null ? value : null;
}

module.exports = { BREED_GROUPS, BREED_KEYS, isValidBreed, normalizeBreed };
