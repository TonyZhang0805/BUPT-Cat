// 猫际关系（F27/F28）客户端纯函数：类型文案 + 按对方性别给可选类型。
//
// 服务端只存「规范关系」，读取时由 cloudfunctions/api/lib/relations.js 逆推成
// 「对方相对当前猫」的显示类型；客户端只负责把这 6 种显示类型翻译成文案，
// 以及在新建/编辑关系时按对方性别限制可选类型（与服务端 validateTypeForSex 一致）。
//
// 校验规则（PRD §5.3）：
//   - friend：任意性别
//   - mother：对方 female / 未知
//   - father、son：对方 male / 未知
//   - daughter：对方 female / 未知
//   - child：仅对方性别未知
//
// 注意：动态 key 必须拼成变量再交给 t()，否则 check-i18n 静态扫描会误判。
const { t } = require('./i18n');

const RELATION_TYPES = ['friend', 'mother', 'father', 'son', 'daughter', 'child'];
const MAX_RELATIONS = 20;

// 新建关系时的初始类型：朋友（最中性，避免默认把对方标成爸爸/妈妈）；
// 「孩子/儿子」那侧的默认父母角色由服务端 inverse 推导（未知性别默认妈妈），不在这里。
const DEFAULT_TYPE_BY_SEX = { male: 'friend', female: 'friend', unknown: 'friend' };

function normalizeSex(sex) {
  return sex === 'male' || sex === 'female' ? sex : 'unknown';
}

function relationLabel(type) {
  if (!type) return '';
  if (RELATION_TYPES.indexOf(type) < 0) return '';
  const dictKey = 'relation.' + type;
  return t(dictKey);
}

// 对方性别 → 可选类型（顺序即界面顺序）
function typesForSex(sex) {
  const target = normalizeSex(sex);
  return RELATION_TYPES.filter((type) => {
    if (type === 'friend') return true;
    if (type === 'mother' || type === 'daughter') return target === 'female' || target === 'unknown';
    if (type === 'father' || type === 'son') return target === 'male' || target === 'unknown';
    return target === 'unknown'; // child
  });
}

function defaultTypeForSex(sex) {
  return DEFAULT_TYPE_BY_SEX[normalizeSex(sex)];
}

function isValidTypeForSex(type, sex) {
  return typesForSex(sex).indexOf(type) >= 0;
}

// 关系文案选项（表单 chip 用）：labels 由调用方按当前语言生成
function typeOptions(sex, selectedType) {
  return typesForSex(sex).map((type) => ({
    type,
    label: relationLabel(type),
    active: type === selectedType,
  }));
}

module.exports = {
  RELATION_TYPES,
  MAX_RELATIONS,
  normalizeSex,
  relationLabel,
  typesForSex,
  defaultTypeForSex,
  isValidTypeForSex,
  typeOptions,
};
