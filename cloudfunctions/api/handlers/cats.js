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

async function bumpLikeTotal(db, cat, delta) {
  const next = Math.max(0, (cat.likeTotal || 0) + delta);
  await db.collection(CATS).doc(cat._id).update({ data: { likeTotal: next, updatedAt: Date.now() } });
  return next;
}

// 多次点赞：每次 +1，天然按 _id 去重成"一人一份计数"
async function like({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  if (cat.isInCatStar) throw new ApiError('VALIDATION', 'err.cat.inCatStar');

  const id = `${user._id}_${cat._id}`;
  const existing = await readLike(db, user._id, cat._id);
  let count;
  if (existing) {
    count = (existing.count || 0) + 1;
    await db.collection(LIKES).doc(id).update({ data: { count } });
  } else {
    count = 1;
    await db.collection(LIKES).add({ data: { _id: id, userId: user._id, catId: cat._id, count } });
  }
  const likeTotal = await bumpLikeTotal(db, cat, 1);
  return { count, likeTotal };
}

async function unlike({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted) throw new ApiError('NOT_FOUND', 'err.cat.notFound');

  const existing = await readLike(db, user._id, cat._id);
  if (!existing || !existing.count) return { count: 0, likeTotal: cat.likeTotal || 0 };

  const count = Math.max(0, existing.count - 1);
  await db.collection(LIKES).doc(`${user._id}_${cat._id}`).update({ data: { count } });
  const likeTotal = await bumpLikeTotal(db, cat, -1);
  return { count, likeTotal };
}

module.exports = { listCats, getCat, like, unlike, findCat, MAX_LIMIT };
