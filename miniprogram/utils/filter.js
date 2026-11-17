// 首页筛选纯函数（F30）：组内多选 OR、组间 AND。
//
// 设计要点：
//   - 无副作用、不依赖 wx：入参 filters 不会被修改（toggle 返回新对象），方便单测。
//   - 叠加顺序由页面负责：先按校区 tab 取列表，再按名字搜索，最后 applyFilters。
//   - 「未知」品种在 filters 里用 '__unknown__' 表示（存库是 null，WXML 不能直接传 null）。

const UNKNOWN_BREED = '__unknown__';
const GROUPS = ['sex', 'breed', 'neutered', 'adopted'];

function emptyFilters() {
  return { sex: [], breed: [], neutered: [], adopted: [] };
}

function cloneFilters(filters) {
  const source = filters || {};
  return {
    sex: (source.sex || []).slice(),
    breed: (source.breed || []).slice(),
    neutered: (source.neutered || []).slice(),
    adopted: (source.adopted || []).slice(),
  };
}

function hasValue(list, value) {
  return (list || []).indexOf(value) >= 0;
}

// 点一个 chip：已选则取消，未选则追加；返回新对象（原对象不动）
function toggle(filters, group, value) {
  const next = cloneFilters(filters);
  if (!next[group]) next[group] = [];
  const index = next[group].indexOf(value);
  if (index >= 0) next[group].splice(index, 1);
  else next[group].push(value);
  return next;
}

// 已选条件总数（组内每个选项各算 1），用于筛选按钮红点
function selectedCount(filters) {
  const source = filters || {};
  return GROUPS.reduce((sum, group) => sum + ((source[group] || []).length), 0);
}

function isEmpty(filters) {
  return selectedCount(filters) === 0;
}

function sexValue(cat) {
  return cat && (cat.sex === 'male' || cat.sex === 'female') ? cat.sex : 'unknown';
}

function breedValue(cat) {
  return cat && cat.breed ? cat.breed : UNKNOWN_BREED;
}

function boolValue(value) {
  return value ? 'yes' : 'no';
}

// 单只猫是否满足全部已选条件
function matches(cat, filters) {
  if (!cat || !filters) return true;
  if (filters.sex && filters.sex.length && !hasValue(filters.sex, sexValue(cat))) return false;
  if (filters.breed && filters.breed.length && !hasValue(filters.breed, breedValue(cat))) return false;
  if (filters.neutered && filters.neutered.length && !hasValue(filters.neutered, boolValue(cat.isNeutered))) {
    return false;
  }
  if (filters.adopted && filters.adopted.length && !hasValue(filters.adopted, boolValue(cat.isAdopted))) {
    return false;
  }
  return true;
}

function applyFilters(cats, filters) {
  if (!filters || isEmpty(filters)) return (cats || []).slice();
  return (cats || []).filter((cat) => matches(cat, filters));
}

module.exports = {
  UNKNOWN_BREED,
  GROUPS,
  emptyFilters,
  cloneFilters,
  toggle,
  selectedCount,
  isEmpty,
  matches,
  applyFilters,
};
