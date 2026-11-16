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

async function listCats({ db, user, payload }) {
  const tab = payload.tab || 'xitucheng';
  const sort = payload.sort || 'newest';
  const where = { ...tabFilter(tab), status: 'approved', deleted: false };

  const res = await db.collection(CATS).where(where).limit(MAX_LIMIT).get();
  const role = user && user.role;
  const cats = sortCats(res && res.data ? res.data : [], sort).map((cat) => projectCat(cat, role));
  return { cats, tab, sort };
}

async function getCat({ db, user, payload }) {
  const cat = await findCat(db, payload.id);
  const isAdmin = user && (user.role === 'admin' || user.role === 'owner');
  if (!cat || cat.deleted || (cat.status !== 'approved' && !isAdmin)) {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }
  const projected = projectCat(cat, user && user.role);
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
async function like({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.isInCatStar) throw new ApiError('VALIDATION', 'err.cat.inCatStar');

  const count = await bumpLikeCount(db, user._id, cat._id, 1);
  const likeTotal = await bumpLikeTotal(db, cat._id, 1);
  return { count, likeTotal };
}

async function unlike({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const existing = await readLike(db, user._id, cat._id);
  if (!existing || !existing.count) return { count: 0, likeTotal: cat.likeTotal || 0 };

  const count = await bumpLikeCount(db, user._id, cat._id, -1);
  const likeTotal = await bumpLikeTotal(db, cat._id, -1);
  return { count, likeTotal };
}

module.exports = { listCats, getCat, like, unlike, findCat, MAX_LIMIT };
