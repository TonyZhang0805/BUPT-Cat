'use strict';

// 云数据库单次 remove 有条数上限，循环删到没有匹配为止
async function removeWhere(db, collection, where, options) {
  const maxLoops = Math.max(1, Math.min(1000, (options && options.maxLoops) || 20));
  let total = 0;
  for (let i = 0; i < maxLoops; i += 1) {
    const res = await db.collection(collection).where(where).remove();
    const removed = (res && res.stats && res.stats.removed) || 0;
    total += removed;
    if (!removed) return total;
  }
  return total;
}

// 批量 update 循环：云数据库单次 update 也可能有条数上限（与 remove 一样），
// 软删评论/批量标记时循环到没有匹配为止，避免漏掉后面的记录。
// 注意：只适用于「更新后不再匹配 where」的批量更新（如 deleted:false → true）；
// 若更新不改变匹配条件，循环会重复命中同一批文档。
async function updateWhere(db, collection, where, data) {
  let total = 0;
  for (let i = 0; i < 20; i += 1) {
    const res = await db.collection(collection).where(where).update({ data });
    const updated = (res && res.stats && res.stats.updated) || 0;
    total += updated;
    if (!updated) return total;
  }
  return total;
}

// 集合不存在错误：云开发 errCode=-502005；测试/不同版本也可能是 message 命中
function isMissingCollectionError(e) {
  if (!e) return false;
  const code = e.errCode !== undefined ? e.errCode : e.code;
  const msg = String(e.errMsg || e.message || '');
  if (/not\s+exist|does\s+not\s+exist|not\s+found|不存在|未找到/i.test(msg) && /collection|集合/i.test(msg)) return true;
  return String(code) === '-502005' && /not\s+exist|does\s+not\s+exist|不存在/i.test(msg);
}
function isAlreadyExistsError(e) {
  if (!e) return false;
  const code = e.errCode !== undefined ? e.errCode : e.code;
  if (String(code) === '-502005') return true;
  const msg = String(e.errMsg || e.message || '');
  return /already exists|already exist|collection.*exists|已存在/i.test(msg);
}

// 集合是否已存在：用一次 limit(1) 探测，避免对已存在集合反复 createCollection。
// 云开发对不存在的集合会抛「collection not exists」，这里当「不存在」处理。
async function collectionExists(db, name) {
  try {
    await db.collection(name).limit(1).get();
    return true;
  } catch (e) {
    return false;
  }
}

// 幂等建集合：已存在 → false；新建 → true；其它错误向上抛（不能把权限错误当成已存在）。
// db 不支持 createCollection（老 fake db / 本地）时直接返回 false，由后续读写自行报错。
async function ensureCollection(db, name) {
  if (!db || typeof db.createCollection !== 'function' || !name) return false;
  if (await collectionExists(db, name)) return false;
  try {
    await db.createCollection(name);
    return true;
  } catch (e) {
    if (isAlreadyExistsError(e)) return false;
    throw e;
  }
}

// 分页取全量：limit 100 + skip（fake db 不支持 skip 时退化为单页）。
// 统计 / AI 快照必须取全量，不能用 aggregate（fake db 不支持）。
async function fetchAll(db, collection, where, options) {
  const opts = options || {};
  const pageSize = Math.max(1, Math.min(100, opts.pageSize || 100));
  const maxPages = Math.max(1, opts.maxPages || 50);
  const out = [];
  const first = db.collection(collection).where(where || {});
  const supportsSkip = typeof first.skip === 'function';
  for (let page = 0; page < maxPages; page += 1) {
    if (page > 0 && !supportsSkip) break;
    // 每页重新构造 query，不依赖 SDK 链式对象是否可变
    let req = page === 0 ? first : db.collection(collection).where(where || {});
    // 固定按 _id 排序，避免 skip 分页期间并发写入导致重复/漏行（复查修复）
    if (typeof req.orderBy === 'function') req = req.orderBy('_id', 'asc');
    if (supportsSkip) req = req.skip(page * pageSize);
    const res = await req.limit(pageSize).get();
    const rows = (res && res.data) || [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

module.exports = { removeWhere, updateWhere, ensureCollection, isAlreadyExistsError, isMissingCollectionError, fetchAll };
