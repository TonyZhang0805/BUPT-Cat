'use strict';

// 猫际关系（PRD §3.2 / §5.3）。
//
// 存储只保留一份「规范关系」：{_id:`aId_bId`, aId<bId, type}，
// type 表示 **bId 相对 aId 的关系**（bId 是 aId 的什么）。
// 客户端选择的关系类型描述「对方相对当前猫」，读写时按视角推导，性别变化后自动跟着变。
//
// 例：A 设 B 为爸爸 → B 是 A 的爸爸 → 存 type=father；
//     B 页面读到自己位于 bId 侧 → inverse(father, sex(A)) = A 是 B 的儿子/女儿/孩子。

const { ApiError } = require('./respond');
const { removeWhere, ensureCollection, fetchAll } = require('./db-util');
const { coverFileId } = require('./cats-util');

const RELATIONS = 'cat_relations';
const CATS = 'cats';
const MAX_RELATIONS = 20;
const QUERY_LIMIT = 100;

// 顺序即详情页关系小卡的排序优先级
const RELATION_TYPES = ['friend', 'mother', 'father', 'son', 'daughter', 'child'];
const RELATION_TYPE_ORDER = RELATION_TYPES;

function isKnown(value) {
  return value === 'male' || value === 'female';
}

// 排序后的规范 id 对（aId < bId）
function pair(aId, bId) {
  const a = String(aId);
  const b = String(bId);
  return a < b ? { aId: a, bId: b } : { aId: b, bId: a };
}

function pairId(aId, bId) {
  const p = pair(aId, bId);
  return `${p.aId}_${p.bId}`;
}

// 孩子的性别：male→son，female→daughter，未知→child
function childOf(sex) {
  if (sex === 'male') return 'son';
  if (sex === 'female') return 'daughter';
  return 'child';
}

// 父母的性别：male→father，female→mother，未知默认 mother（PRD §2.3）
function parentOf(sex) {
  if (sex === 'male') return 'father';
  return 'mother';
}

// 反向推导：type 描述 sexOfDescribed 相对另一只猫的关系，求另一只猫相对 sexOfDescribed 的关系
function inverse(type, sexOfDescribed) {
  if (type === 'friend') return 'friend';
  if (type === 'mother' || type === 'father') return childOf(sexOfDescribed);
  if (type === 'son' || type === 'daughter' || type === 'child') return parentOf(sexOfDescribed);
  return null;
}

function isValidType(type) {
  return typeof type === 'string' && RELATION_TYPES.indexOf(type) >= 0;
}

// 类型与「对方」性别校验（客户端选择描述对方，故按对方性别判断）：
// friend 任意；mother/daughter 只允许 female/null；father/son 只允许 male/null；child 只允许 null。
function validateTypeForSex(type, targetSex) {
  if (!isValidType(type)) return false;
  if (type === 'friend') return true;
  const known = isKnown(targetSex);
  if (type === 'mother' || type === 'daughter') return !known || targetSex === 'female';
  if (type === 'father' || type === 'son') return !known || targetSex === 'male';
  if (type === 'child') return !known;
  return false;
}

// 写入换算：用户选择 → 存储 type（描述 bId 相对 aId）。
// currentIsA=true 时 type = 用户选择；否则按 PRD §5.3 反推。
function storageTypeFromSelection(selectedType, currentIsA, currentSex) {
  if (currentIsA) return selectedType;
  if (selectedType === 'friend') return 'friend';
  if (selectedType === 'mother' || selectedType === 'father') return childOf(currentSex);
  if (selectedType === 'son' || selectedType === 'daughter' || selectedType === 'child') {
    return parentOf(currentSex);
  }
  return null;
}

// 存储两份角色：type = bId 相对 aId（aId 页面展示），
// inverseType = aId 相对 bId（bId 页面展示）。逆推只用于兼容旧文档。
// 这样「未知性别的猫被显式设为爸爸」不会在显示时被默认成妈妈。
function buildStoredTypes(selectedType, currentIsA, currentSex) {
  if (!selectedType) return null;
  if (currentIsA) {
    return { type: selectedType, inverseType: inverse(selectedType, currentSex) };
  }
  return { type: inverse(selectedType, currentSex), inverseType: selectedType };
}

// 读取换算：aId 页面看 type；bId 页面看 inverseType。旧文档没有 inverseType 时才逆推。
// otherSex 传「对方那只猫」的性别（aId 的性别），仅在旧文档兜底时使用。
function displayType(row, catId, otherSex) {
  if (!row) return null;
  if (row.aId === catId) return row.type;
  if (row.inverseType) return row.inverseType;
  return inverse(row.type, otherSex);
}

// ---------- 校验 ----------

// 入参 [{catId,type}] → 去重后的列表；非法直接抛 VALIDATION。
// 同一目标重复且类型不同 → relationDuplicate；完全相同 → 去重（最后一条为准）。
function normalizeRequested(catId, list) {
  if (!Array.isArray(list)) throw new ApiError('VALIDATION', 'err.validation');
  if (list.length > MAX_RELATIONS) throw new ApiError('VALIDATION', 'err.cat.relationTooMany');
  const byTarget = new Map();
  for (const item of list) {
    if (!item || typeof item !== 'object') throw new ApiError('VALIDATION', 'err.validation');
    const targetId = typeof item.catId === 'string' ? item.catId : '';
    if (!targetId) throw new ApiError('VALIDATION', 'err.cat.relationTarget');
    if (!isValidType(item.type)) throw new ApiError('VALIDATION', 'err.cat.relationTypeInvalid');
    if (catId && targetId === catId) throw new ApiError('VALIDATION', 'err.cat.relationSelf');
    if (byTarget.has(targetId)) {
      if (byTarget.get(targetId) !== item.type) throw new ApiError('VALIDATION', 'err.cat.relationDuplicate');
      continue;
    }
    byTarget.set(targetId, item.type);
  }
  const items = [];
  byTarget.forEach((type, targetId) => items.push({ catId: targetId, type }));
  if (items.length > MAX_RELATIONS) throw new ApiError('VALIDATION', 'err.cat.relationTooMany');
  return items;
}

async function findCat(db, catId) {
  if (!catId || typeof catId !== 'string') return null;
  try {
    const res = await db.collection(CATS).doc(catId).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 校验入参 + 目标猫（必须 approved && !deleted）+ 类型/性别。
// catId 可为 null（新建猫提交时尚未生成 _id，不可能自环）。
async function prepareRelations(db, catId, list) {
  const items = normalizeRequested(catId, list);
  for (const item of items) {
    const target = await findCat(db, item.catId);
    if (!target || target.deleted || target.status !== 'approved') {
      throw new ApiError('VALIDATION', 'err.cat.relationTarget');
    }
    if (!validateTypeForSex(item.type, target.sex)) {
      throw new ApiError('VALIDATION', 'err.cat.relationTypeInvalid');
    }
    item.targetSex = target.sex === undefined ? null : target.sex;
  }
  return items;
}

// ---------- 读 ----------

async function queryRaw(db, where) {
  try {
    const res = await db.collection(RELATIONS).where(where).limit(QUERY_LIMIT).get();
    return (res && res.data) || [];
  } catch (e) {
    // 集合可能还没建（ensureCollections 之前）：按空处理
    return [];
  }
}

async function readRelationsForCat(db, catId) {
  if (!catId) return [];
  const [asA, asB] = await Promise.all([queryRaw(db, { aId: catId }), queryRaw(db, { bId: catId })]);
  const seen = new Set();
  const out = [];
  for (const row of asA.concat(asB)) {
    if (!row || !row._id || seen.has(row._id)) continue;
    seen.add(row._id);
    out.push(row);
  }
  return out;
}

// 批量按 id 取猫（_.in 不可用时逐条）
async function fetchCatsByIds(db, ids) {
  const map = new Map();
  const unique = [];
  for (const id of ids || []) {
    if (id && !map.has(id) && unique.indexOf(id) < 0) unique.push(id);
  }
  if (!unique.length) return map;
  const cmd = db.command || {};
  if (cmd.in) {
    try {
      const res = await db.collection(CATS).where({ _id: cmd.in(unique) }).limit(QUERY_LIMIT).get();
      for (const row of (res && res.data) || []) map.set(row._id, row);
      return map;
    } catch (e) {
      /* 退化为逐条 */
    }
  }
  for (const id of unique) {
    const cat = await findCat(db, id);
    if (cat) map.set(id, cat);
  }
  return map;
}

function sortRelations(list) {
  return list.sort((a, b) => {
    const ai = RELATION_TYPE_ORDER.indexOf(a.type);
    const bi = RELATION_TYPE_ORDER.indexOf(b.type);
    if (ai !== bi) return ai - bi;
    const an = String(a.name || '');
    const bn = String(b.name || '');
    if (an < bn) return -1;
    if (an > bn) return 1;
    return String(a.catId).localeCompare(String(b.catId));
  });
}

// 详情页 relations：目标过滤 approved && !deleted，返回显示类型 + 封面 fileId
async function relationsForCat(db, cat) {
  if (!cat || !cat._id) return [];
  const rows = await readRelationsForCat(db, cat._id);
  if (!rows.length) return [];
  const otherIds = rows.map((row) => (row.aId === cat._id ? row.bId : row.aId));
  const others = await fetchCatsByIds(db, otherIds);
  const out = [];
  for (const row of rows) {
    const otherId = row.aId === cat._id ? row.bId : row.aId;
    const other = others.get(otherId);
    if (!other || other.deleted || other.status !== 'approved') continue;
    const type = displayType(row, cat._id, other.sex);
    if (!type) continue;
    out.push({
      catId: other._id,
      name: other.name || '',
      campus: other.campus,
      sex: other.sex === undefined ? null : other.sex,
      breed: other.breed === undefined ? null : other.breed,
      coverFileId: coverFileId(other.photos, other.coverPhotoId),
      type,
    });
  }
  return sortRelations(out);
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// 批量读（AI 快照用）：所有涉及 catIds 的关系行（任一端的猫都在 catIds 里）
async function readRelationsForMany(db, catIds) {
  const ids = (catIds || []).filter(Boolean);
  if (!ids.length) return [];
  const seen = new Set();
  const out = [];
  const push = (rows) => {
    for (const row of rows) {
      if (!row || !row._id || seen.has(row._id)) continue;
      seen.add(row._id);
      out.push(row);
    }
  };
  const cmd = db.command || {};
  if (cmd.in) {
    for (const chunk of chunks(ids, 50)) {
      try {
        push(await fetchAll(db, RELATIONS, { aId: cmd.in(chunk) }));
        push(await fetchAll(db, RELATIONS, { bId: cmd.in(chunk) }));
      } catch (e) {
        /* 集合不存在 → 空 */
      }
    }
    return out;
  }
  for (const id of ids) {
    push(await queryRaw(db, { aId: id }));
    push(await queryRaw(db, { bId: id }));
  }
  return out;
}

// 批量关系摘要（AI 快照）：Map<catId, [{type,name}]>
async function relationSummariesForCats(db, cats) {
  const byId = new Map();
  const result = new Map();
  for (const cat of cats || []) {
    byId.set(cat._id, cat);
    result.set(cat._id, []);
  }
  const rows = await readRelationsForMany(db, [...byId.keys()]);
  for (const row of rows) {
    const a = byId.get(row.aId);
    const b = byId.get(row.bId);
    if (!a || !b) continue; // 另一端未通过/已删除/不在快照范围
    const typeForA = row.type;
    const typeForB = row.inverseType || inverse(row.type, a.sex);
    if (typeForA) result.get(a._id).push({ type: typeForA, name: b.name || '' });
    if (typeForB) result.get(b._id).push({ type: typeForB, name: a.name || '' });
  }
  result.forEach((list) => sortRelations(list));
  return result;
}

// ---------- 写 ----------

// 当前猫自己的角色（bId 侧是 type、aId 侧是 inverseType）性别变了要重新规范化
// （father→mother、son→daughter、child→son/daughter）。对方的角色不变。
function normalizeStoredTypeForCatSex(type, sex) {
  if (type === 'mother' || type === 'father') return parentOf(sex);
  if (type === 'son' || type === 'daughter' || type === 'child') return childOf(sex);
  return type;
}

// 把校验过的 items 落库：与现有 doc diff（删不在新列表的、upsert 新增/变更）。
// cat: {_id, sex}；sex 用于 bId 侧写入的反推。
//
// 关键：对方编辑保存时会把“当前视角的显示类型”全量回传，而显示→存储是有损的
// （例如 A 的页面看到 B 是 son，B 的存储规范类型可能是 father）。所以已存在的关系
// 如果“按当前视角显示出来的类型”与用户提交的一致，就保留原规范类型，不重写；
// 否则才按当前猫性别重新计算。性别变化时先把 bId 侧的角色按新性别规范化。
async function persistRelations(db, cat, items, options) {
  if (!cat || !cat._id) return { saved: 0, removed: 0, normalized: 0 };
  const opts = options || {};
  const now = opts.now || Date.now();
  const actorId = opts.actorId || null;

  const existing = await readRelationsForCat(db, cat._id);
  const existingByPair = new Map();
  for (const row of existing) existingByPair.set(row._id, row);

  let normalized = 0;
  if (opts.sexChanged) {
    await ensureCollection(db, RELATIONS);
    for (const row of existing) {
      if (row.bId === cat._id) {
        // 当前猫是 bId：它自己的角色是 type
        const next = normalizeStoredTypeForCatSex(row.type, cat.sex);
        if (!next || next === row.type) continue;
        try {
          await db.collection(RELATIONS).doc(row._id).update({ data: { type: next, updatedAt: now } });
          row.type = next;
          normalized += 1;
        } catch (e) {
          /* 单条失败不阻塞其余关系 */
        }
      } else if (row.aId === cat._id) {
        // 当前猫是 aId：它自己的角色是 inverseType（旧文档按新性别补算）
        const next = row.inverseType
          ? normalizeStoredTypeForCatSex(row.inverseType, cat.sex)
          : inverse(row.type, cat.sex);
        if (!next || next === row.inverseType) continue;
        try {
          await db.collection(RELATIONS).doc(row._id).update({ data: { inverseType: next, updatedAt: now } });
          row.inverseType = next;
          normalized += 1;
        } catch (e) {
          /* 单条失败不阻塞其余关系 */
        }
      }
    }
  }

  // items 为 null/undefined：只做性别规范化，不改关系集合
  if (!Array.isArray(items)) return { saved: existing.length, removed: 0, normalized };

  const desired = new Map();
  for (const item of items) {
    const p = pair(cat._id, item.catId);
    const _id = `${p.aId}_${p.bId}`;
    const old = existingByPair.get(_id);
    const targetSex = item.targetSex === undefined ? null : item.targetSex;
    let stored = null;
    if (old) {
      const shown = displayType(old, cat._id, targetSex);
      // 用户没有改变“当前视角看到的关系”：保留原两份角色，避免有损往返改写
      if (shown === item.type) {
        const aIdSex = p.aId === cat._id ? cat.sex : targetSex;
        stored = {
          type: old.type,
          inverseType: old.inverseType || inverse(old.type, aIdSex),
        };
      }
    }
    if (!stored) stored = buildStoredTypes(item.type, p.aId === cat._id, cat.sex);
    if (!stored || !stored.type || !stored.inverseType) {
      throw new ApiError('VALIDATION', 'err.cat.relationTypeInvalid');
    }
    desired.set(_id, { _id, aId: p.aId, bId: p.bId, type: stored.type, inverseType: stored.inverseType });
  }

  const toRemove = [...existingByPair.keys()].filter((id) => !desired.has(id));
  const toCreate = [...desired.values()].filter((row) => !existingByPair.has(row._id));
  const toUpdate = [...desired.values()].filter((row) => {
    const old = existingByPair.get(row._id);
    return old && (old.type !== row.type || old.inverseType !== row.inverseType);
  });
  if (!toRemove.length && !toCreate.length && !toUpdate.length) {
    return { saved: desired.size, removed: 0, normalized };
  }

  await ensureCollection(db, RELATIONS);
  for (const id of toRemove) {
    try {
      await removeWhere(db, RELATIONS, { _id: id });
    } catch (e) {
      /* 清理失败不阻塞其余写入 */
    }
  }
  for (const row of toCreate) {
    await db.collection(RELATIONS).add({
      data: { ...row, createdAt: now, updatedAt: now, createdBy: actorId },
    });
  }
  for (const row of toUpdate) {
    await db.collection(RELATIONS).doc(row._id).update({
      data: { type: row.type, inverseType: row.inverseType, updatedAt: now },
    });
  }
  return { saved: desired.size, removed: toRemove.length, normalized };
}

// 一步走：校验 + 落库（当前猫必须已有 _id）
async function saveRelations(db, cat, list, options) {
  const items = await prepareRelations(db, cat && cat._id, list);
  return persistRelations(db, cat, items, options);
}

// 删猫 / 驳回待审猫时清理关系（对称两端）。
// 清理失败不阻塞主流程：读取时还会按目标 approved && !deleted 过滤，孤儿关系不可见。
async function removeRelationsForCat(db, catId) {
  if (!catId) return 0;
  let removed = 0;
  try {
    removed += await removeWhere(db, RELATIONS, { aId: catId });
  } catch (e) {
    /* 集合不存在 */
  }
  try {
    removed += await removeWhere(db, RELATIONS, { bId: catId });
  } catch (e) {
    /* 集合不存在 */
  }
  return removed;
}

// reset 用：清空整张关系表（集合不存在返回 -1）
async function clearRelations(db) {
  const exists = db.command && db.command.exists ? db.command.exists(true) : true;
  try {
    return await removeWhere(db, RELATIONS, { _id: exists });
  } catch (e) {
    return -1;
  }
}

module.exports = {
  RELATIONS,
  MAX_RELATIONS,
  RELATION_TYPES,
  RELATION_TYPE_ORDER,
  pair,
  pairId,
  childOf,
  parentOf,
  inverse,
  normalizeStoredTypeForCatSex,
  isValidType,
  validateTypeForSex,
  storageTypeFromSelection,
  buildStoredTypes,
  displayType,
  normalizeRequested,
  prepareRelations,
  persistRelations,
  saveRelations,
  relationsForCat,
  relationSummariesForCats,
  readRelationsForCat,
  readRelationsForMany,
  fetchCatsByIds,
  removeRelationsForCat,
  clearRelations,
};
