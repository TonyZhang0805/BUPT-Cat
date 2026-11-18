'use strict';

// 收藏（PRD §3.7 / §4.2 / §5.1）。
//
// - 集合 cat_favorites：_id = `${userId}_${catId}` 去重，一人一猫一条；
// - cats.favoriteTotal 冗余计数：原子 inc，读回为负时兜底钉回 0；
// - 只允许收藏 approved && !deleted 的猫（喵星猫可收藏）；
// - 集合可能还没建（ensureCollections 之前）：读按空处理，写前 ensureCollection。

const { ApiError } = require('../lib/respond');
const { projectCat } = require('../lib/project');
const { ensureCollection, removeWhere } = require('../lib/db-util');
const { fetchCatsByIds } = require('../lib/relations');
const { normalizeSort, sortCats } = require('../lib/cats-util');
const { attachMyLikeCount } = require('./cats');

const CATS = 'cats';
const FAVORITES = 'cat_favorites';
const MAX_LIMIT = 100;
const CAMPUSES = ['xitucheng', 'shahe'];
const SCOPES = ['all', 'xitucheng', 'shahe'];

async function findCat(db, catId) {
  if (!catId || typeof catId !== 'string') return null;
  try {
    const res = await db.collection(CATS).doc(catId).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 收藏目标：必须存在、approved、未删除（喵星猫也允许）
async function requireApprovedCat(db, catId) {
  const cat = await findCat(db, catId);
  if (!cat || cat.deleted || cat.status !== 'approved') {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }
  return cat;
}

function favoriteId(userId, catId) {
  return `${userId}_${catId}`;
}

async function readFavorite(db, userId, catId) {
  if (!userId || !catId) return null;
  try {
    const res = await db.collection(FAVORITES).doc(favoriteId(userId, catId)).get();
    return (res && res.data) || null;
  } catch (e) {
    return null; // 没收藏过 / 集合不存在
  }
}

function currentTotal(cat) {
  const n = cat && typeof cat.favoriteTotal === 'number' ? cat.favoriteTotal : 0;
  return Math.max(0, n);
}

// 原子增减 + 负数兜底（PRD §3.7 / §10）
async function bumpFavoriteTotal(db, catId, delta) {
  const inc = db.command && db.command.inc ? db.command.inc(delta) : delta;
  await db.collection(CATS).doc(catId).update({ data: { favoriteTotal: inc, updatedAt: Date.now() } });
  const fresh = await findCat(db, catId);
  const total = fresh && typeof fresh.favoriteTotal === 'number' ? fresh.favoriteTotal : 0;
  if (total < 0) {
    await db.collection(CATS).doc(catId).update({ data: { favoriteTotal: 0 } });
    return 0;
  }
  return total;
}

// 收藏：幂等。已收藏不重复 +1；连点两次只应用最后一次状态。
async function favorite({ db, user, payload }) {
  const cat = await requireApprovedCat(db, payload && payload.catId);
  await ensureCollection(db, FAVORITES);

  const existing = await readFavorite(db, user._id, cat._id);
  if (existing) return { favorited: true, favoriteTotal: currentTotal(cat) };

  let inserted = false;
  try {
    await db.collection(FAVORITES).add({
      data: { _id: favoriteId(user._id, cat._id), userId: user._id, catId: cat._id, createdAt: Date.now() },
    });
    inserted = true;
  } catch (e) {
    // 并发下另一请求已插入：以库里是否有记录为准，不重复计数
    const again = await readFavorite(db, user._id, cat._id);
    if (!again) throw e;
  }

  if (!inserted) return { favorited: true, favoriteTotal: currentTotal(await findCat(db, cat._id)) };
  let favoriteTotal;
  try {
    favoriteTotal = await bumpFavoriteTotal(db, cat._id, 1);
  } catch (e) {
    // 明细写成功但计数写失败：回滚明细，避免「有收藏行但 favoriteTotal 永久少 1」
    try {
      await removeWhere(db, FAVORITES, { _id: favoriteId(user._id, cat._id) });
    } catch (err) {
      /* 回滚失败：记录由 reconcileFavorites 兜底 */
      console.error('[api] favorite rollback failed', err);
    }
    throw e;
  }
  return { favorited: true, favoriteTotal };
}

// 取消收藏：幂等。没有记录时不动计数；有记录才 -1（负数兜底在 bump 里）。
async function unfavorite({ db, user, payload }) {
  const cat = await requireApprovedCat(db, payload && payload.catId);
  await ensureCollection(db, FAVORITES);

  const existing = await readFavorite(db, user._id, cat._id);
  if (!existing) return { favorited: false, favoriteTotal: currentTotal(cat) };

  // 只有真的删掉了记录才 -1：并发/连点两个 unfavorite 都读到旧记录时，
  // 后一个 removeWhere 返回 0，不能再扣一次（否则 favoriteTotal 永久偏小）。
  const removed = await removeWhere(db, FAVORITES, { _id: favoriteId(user._id, cat._id) });
  if (!removed) {
    return { favorited: false, favoriteTotal: currentTotal(await findCat(db, cat._id)) };
  }
  let favoriteTotal;
  try {
    favoriteTotal = await bumpFavoriteTotal(db, cat._id, -1);
  } catch (e) {
    // 计数写失败：把收藏行恢复，保持「行存在 ⇔ favoriteTotal 含它」
    try {
      await db.collection(FAVORITES).add({
        data: {
          _id: favoriteId(user._id, cat._id),
          userId: user._id,
          catId: cat._id,
          createdAt: (existing && existing.createdAt) || Date.now(),
        },
      });
    } catch (err) {
      console.error('[api] unfavorite rollback failed', err);
    }
    throw e;
  }
  return { favorited: false, favoriteTotal };
}

function normalizeCampus(value) {
  if (value === undefined || value === null || value === '') return 'all';
  if (SCOPES.indexOf(value) < 0) throw new ApiError('VALIDATION', 'err.cat.campusInvalid');
  return value;
}

// 我的收藏：total = 全部校区有效收藏数；cats 按 campus 过滤（缺省/all 全部）。
// 列表与首页一致：同一套排序（likes/newest），收藏页可切换；同赞时按猫的 createdAt。
// sort 与 listCats 同口径：只认 'newest'，其余一律按点赞数（避免客户端传错就报错）。
async function listFavorites({ db, user, payload }) {
  const campus = normalizeCampus(payload && payload.campus);
  const sort = normalizeSort(payload && payload.sort);

  let rows = [];
  try {
    const res = await db.collection(FAVORITES).where({ userId: user._id }).limit(MAX_LIMIT).get();
    rows = (res && res.data) || [];
  } catch (e) {
    rows = []; // 集合还没建：空列表
  }
  rows = rows.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const byId = await fetchCatsByIds(db, rows.map((row) => row.catId));
  const valid = [];
  for (const row of rows) {
    const cat = byId.get(row.catId);
    if (!cat || cat.deleted || cat.status !== 'approved') continue;
    const projected = projectCat(cat, user.role, user._id);
    if (!projected) continue;
    projected.myFavorited = true;
    valid.push(projected);
  }

  // 首页同款卡片：补当前用户的点赞状态，并按 sort 排序（不是按收藏时间）
  const withLikes = await attachMyLikeCount(db, user._id, valid);
  const sorted = sortCats(withLikes, sort);
  const total = sorted.length; // 全部校区有效收藏总数（页面顶部展示）
  const cats = campus === 'all' ? sorted : sorted.filter((cat) => cat.campus === campus);
  return { cats, total };
}

module.exports = {
  favorite,
  unfavorite,
  listFavorites,
  readFavorite,
  favoriteId,
  bumpFavoriteTotal,
  normalizeCampus,
  FAVORITES,
  CAMPUSES,
  MAX_LIMIT,
};
