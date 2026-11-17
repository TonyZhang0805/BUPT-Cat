'use strict';

const { ApiError } = require('../lib/respond');
const { projectCat } = require('../lib/project');
const { resolveCover, tabFilter, sortCats } = require('../lib/cats-util');

const CATS = 'cats';
const LIKES = 'cat_likes';
const MAX_LIMIT = 100;

async function findCat(db, catId) {
  if (!catId || typeof catId !== 'string') throw new ApiError('VALIDATION', 'err.cat.notFound');
  try {
    const res = await db.collection(CATS).doc(catId).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 把「当前用户在这只猫上点过几次赞」补进返回结果：客户端据此决定爱心是否变粉、
// 「取消赞」按钮是否可点（点了多少才能取消多少）。
async function attachMyLikeCount(db, userId, cats) {
  if (!userId || !cats || !cats.length) return cats;
  const ids = cats.map((cat) => cat._id);
  const cmd = db.command || {};
  const cond = ids.length === 1 ? ids[0] : cmd.in ? cmd.in(ids) : ids;
  let rows = [];
  try {
    const res = await db.collection(LIKES).where({ userId, catId: cond }).limit(MAX_LIMIT).get();
    rows = (res && res.data) || [];
  } catch (e) {
    rows = [];
  }
  const counts = {};
  rows.forEach((row) => {
    counts[row.catId] = row.count || 0;
  });
  return cats.map((cat) => Object.assign({}, cat, { myLikeCount: counts[cat._id] || 0 }));
}

async function listCats({ db, user, payload }) {
  const tab = payload.tab || 'xitucheng';
  const sort = payload.sort || 'likes';
  const where = { ...tabFilter(tab), status: 'approved', deleted: false };

  const res = await db.collection(CATS).where(where).limit(MAX_LIMIT).get();
  const role = user && user.role;
  const viewerId = user && user._id;
  const cats = sortCats(res && res.data ? res.data : [], sort).map((cat) =>
    projectCat(cat, role, viewerId)
  );
  return { cats: await attachMyLikeCount(db, user && user._id, cats), tab, sort };
}

async function getCat({ db, user, payload }) {
  const cat = await findCat(db, payload.id);
  const isAdmin = user && (user.role === 'admin' || user.role === 'owner');
  if (!cat || cat.deleted || (cat.status !== 'approved' && !isAdmin)) {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }
  const projected = projectCat(cat, user && user.role, user && user._id);
  const like = user ? await readLike(db, user._id, cat._id) : null;
  projected.myLikeCount = (like && like.count) || 0;
  return { cat: projected, coverPhotoId: resolveCover(projected.photos, cat.coverPhotoId) };
}

async function readLike(db, userId, catId) {
  const id = `${userId}_${catId}`;
  try {
    const res = await db.collection(LIKES).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 原子增减：避免读-改-写丢计数
async function bumpLikeTotal(db, catId, delta) {
  const inc = db.command && db.command.inc ? db.command.inc(delta) : delta;
  await db.collection(CATS).doc(catId).update({ data: { likeTotal: inc, updatedAt: Date.now() } });
  const fresh = await findCat(db, catId);
  const total = (fresh && fresh.likeTotal) || 0;
  if (total < 0) {
    await db.collection(CATS).doc(catId).update({ data: { likeTotal: 0 } });
    return 0;
  }
  return total;
}

async function bumpLikeCount(db, userId, catId, delta) {
  const id = `${userId}_${catId}`;
  const inc = db.command && db.command.inc ? db.command.inc(delta) : delta;
  if (delta > 0) {
    const res = await db.collection(LIKES).doc(id).update({ data: { count: inc } });
    const updated = (res && res.stats && res.stats.updated) || 0;
    if (updated === 0) {
      try {
        await db.collection(LIKES).add({ data: { _id: id, userId, catId, count: 1 } });
      } catch (e) {
        // 并发下另一个请求已插入，退化成自增
        await db.collection(LIKES).doc(id).update({ data: { count: inc } });
      }
    }
  } else {
    try {
      await db.collection(LIKES).doc(id).update({ data: { count: inc } });
    } catch (e) {
      /* 没有点赞记录时忽略 */
    }
  }
  const like = await readLike(db, userId, catId);
  return (like && like.count) || 0;
}

// 多次点赞：每次 +1，天然按 _id 去重成"一人一份计数"
// 喵星猫同样可以点赞（owner 需求：同学想起去世的猫还是想给它点赞）
async function like({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted || cat.status !== 'approved') {
    // 待审/被驳回的档案对用户不存在：不能靠 submitCat 返回的 _id 提前刷赞
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }

  const count = await bumpLikeCount(db, user._id, cat._id, 1);
  const likeTotal = await bumpLikeTotal(db, cat._id, 1);
  return { count, likeTotal };
}

// 取消赞：只能取消自己点过的数量（点几次最多取消几次），不允许把 likeTotal 扣成负数
// 喵星猫同样可以取消赞
async function unlike({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted || cat.status !== 'approved') {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }

  const existing = await readLike(db, user._id, cat._id);
  if (!existing || !existing.count) return { count: 0, likeTotal: cat.likeTotal || 0 };

  const count = await bumpLikeCount(db, user._id, cat._id, -1);
  if (count < 0) {
    // 并发下扣成负数：把个人计数钉回 0，且不扣总数（这次等价于「没有可取消的赞」）
    try {
      await db.collection(LIKES).doc(`${user._id}_${cat._id}`).update({ data: { count: 0 } });
    } catch (e) {
      /* 兜底失败不影响主流程 */
    }
    return { count: 0, likeTotal: await bumpLikeTotal(db, cat._id, 0) };
  }
  const likeTotal = await bumpLikeTotal(db, cat._id, -1);
  return { count, likeTotal };
}

module.exports = { listCats, getCat, like, unlike, findCat, MAX_LIMIT };
