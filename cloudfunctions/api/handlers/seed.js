'use strict';

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const { buildSeedCats, buildSeedComments } = require('../lib/seed-data');

const CATS = 'cats';
const COMMENTS = 'comments';
const LIKES = 'cat_likes';
const CONFIG = 'config';

// 云数据库单次 remove 有条数上限，循环删
async function removeWhere(db, collection, where) {
  let total = 0;
  for (let i = 0; i < 20; i += 1) {
    const res = await db.collection(collection).where(where).remove();
    const removed = (res && res.stats && res.stats.removed) || 0;
    total += removed;
    if (!removed) return total;
  }
  return total;
}

async function seed(ctx) {
  const { db, user } = ctx;
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');

  const now = Date.now();
  const cats = buildSeedCats({ owner: user, now });
  const comments = buildSeedComments({ cats, owner: user, now });

  await removeWhere(db, CATS, { seeded: true });
  await removeWhere(db, COMMENTS, { seeded: true });
  // 清点赞记录，避免与重置后的 likeTotal 漂移
  try {
    const exists = db.command && db.command.exists ? db.command.exists(true) : true;
    await removeWhere(db, LIKES, { catId: exists });
  } catch (e) {
    /* 清理失败不阻塞 seed */
  }

  for (const cat of cats) {
    await db.collection(CATS).add({ data: cat });
  }
  for (const comment of comments) {
    await db.collection(COMMENTS).add({ data: comment });
  }
  await db.collection(CONFIG).doc('app').update({ data: { seededAt: now } });

  return { cats: cats.length, comments: comments.length };
}

async function reset(ctx) {
  const { db, user } = ctx;
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');

  // 云数据库不接受空 where 的 remove，用 db.command.exists(true) 构造非空条件
  const exists = db.command && db.command.exists ? db.command.exists(true) : true;
  const all = { _id: exists };
  const cats = await removeWhere(db, CATS, all);
  const comments = await removeWhere(db, COMMENTS, all);
  let likes = 0;
  try {
    likes = await removeWhere(db, LIKES, { catId: exists });
  } catch (e) {
    likes = -1; // 清理失败不影响 reset 主流程（猫与评论已清空）
  }
  return { removed: { cats, comments, likes } };
}

module.exports = { seed, reset };
