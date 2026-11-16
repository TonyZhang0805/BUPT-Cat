'use strict';

const { pickWritable } = require('./project');
const { TAG_KEYS } = require('./seed-data');

const CAMPUSES = ['xitucheng', 'shahe'];
const SEXES = ['male', 'female'];
const MAX_NAME = 20;
const MAX_INTRO = 500;

function isAdmin(role) {
  return role === 'admin' || role === 'owner';
}

function str(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// 校验提交/编辑字段：先按角色白名单裁剪，再校验内容
function validateCatFields(role, action, payload) {
  const raw = pickWritable(role, action, payload || {});
  const value = {};

  const name = str(raw.name);
  if (!name) return { ok: false, errorKey: 'err.cat.nameRequired' };
  if (name.length > MAX_NAME) return { ok: false, errorKey: 'err.cat.nameTooLong' };
  value.name = name;

  if (raw.campus !== undefined) {
    if (CAMPUSES.indexOf(raw.campus) < 0) return { ok: false, errorKey: 'err.cat.campusInvalid' };
    value.campus = raw.campus;
  }

  if (raw.intro !== undefined) {
    if (typeof raw.intro !== 'string') return { ok: false, errorKey: 'err.validation' };
    const intro = raw.intro.trim();
    if (intro.length > MAX_INTRO) return { ok: false, errorKey: 'err.cat.introTooLong' };
    value.intro = intro;
  }

  if (raw.birthYear !== undefined && raw.birthYear !== null) {
    const year = Number(raw.birthYear);
    if (!Number.isInteger(year) || year < 1990 || year > 2100) return { ok: false, errorKey: 'err.cat.birthInvalid' };
    value.birthYear = year;
  } else if (raw.birthYear === null) {
    value.birthYear = null;
  }

  if (raw.birthMonth !== undefined && raw.birthMonth !== null) {
    const month = Number(raw.birthMonth);
    if (!Number.isInteger(month) || month < 1 || month > 12) return { ok: false, errorKey: 'err.cat.birthInvalid' };
    value.birthMonth = month;
  } else if (raw.birthMonth === null) {
    value.birthMonth = null;
  }

  if (raw.sex !== undefined) {
    if (raw.sex !== null && SEXES.indexOf(raw.sex) < 0) return { ok: false, errorKey: 'err.cat.sexInvalid' };
    value.sex = raw.sex;
  }

  if (raw.personalityTags !== undefined) {
    if (!Array.isArray(raw.personalityTags)) return { ok: false, errorKey: 'err.validation' };
    // 标签上限跟随注册表长度（TAG_KEYS），加标签时只需扩枚举，不用改这里
    const picked = [];
    for (const tag of raw.personalityTags) {
      if (TAG_KEYS.indexOf(tag) < 0) return { ok: false, errorKey: 'err.cat.tagInvalid' };
      if (picked.indexOf(tag) < 0) picked.push(tag);
    }
    value.personalityTags = picked.slice(0, TAG_KEYS.length);
  }

  for (const key of ['location', 'isNeutered', 'isAdopted', 'isInCatStar']) {
    if (raw[key] !== undefined) value[key] = raw[key];
  }

  return { ok: true, value };
}

// 审批通过时把待审编辑合并进猫本体
function applyPendingEdit(cat) {
  if (!cat || !cat.pendingEdit || !cat.pendingEdit.fields) return cat;
  return { ...cat, ...cat.pendingEdit.fields, pendingEdit: null };
}

function canApprove(user) {
  return !!user && isAdmin(user.role);
}

module.exports = { validateCatFields, applyPendingEdit, canApprove, CAMPUSES, SEXES, MAX_NAME, MAX_INTRO };
