'use strict';

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const { buildSeedCats, buildSeedComments, buildSeedRelations } = require('../lib/seed-data');
const { removeWhere, ensureCollection } = require('../lib/db-util');
const { RELATIONS, clearRelations } = require('../lib/relations');

const CATS = 'cats';
const COMMENTS = 'comments';
const LIKES = 'cat_likes';
const CONFIG = 'config';
const FAVORITES = 'cat_favorites';

async function seed(ctx) {
  const { db, user } = ctx;
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');

  const now = Date.now();
  const cats = buildSeedCats({ owner: user, now });
  const comments = buildSeedComments({ cats, owner: user, now });
  const relations = buildSeedRelations({ owner: user, now });

  await removeWhere(db, CATS, { seeded: true });
  await removeWhere(db, COMMENTS, { seeded: true });
  // 只清种子猫的点赞记录：用户自己投稿的猫的赞不能连带清掉，
  // 否则这些猫的 likeTotal 会永久偏高（演示前跑 seed 会静默丢真实点赞）。
  const seedCatIds = cats.map((cat) => cat._id);
  try {
    if (db.command && db.command.in) {
      await removeWhere(db, LIKES, { catId: db.command.in(seedCatIds) });
    } else {
      for (const catId of seedCatIds) await removeWhere(db, LIKES, { catId });
    }
  } catch (e) {
    /* 清理失败不阻塞 seed */
  }
  // 种子猫的收藏记录：种子猫会删除重建（favoriteTotal 归零），
  // 不清理会让 favoriteTotal 与 cat_favorites 记录长期漂移（与 cat_likes 同理）。
  try {
    if (db.command && db.command.in) {
      await removeWhere(db, FAVORITES, { catId: db.command.in(seedCatIds) });
    } else {
      for (const catId of seedCatIds) await removeWhere(db, FAVORITES, { catId });
    }
  } catch (e) {
    /* 集合不存在 / 清理失败不阻塞 seed */
  }
  // 旧种子关系按 seeded:true 清理；集合可能还没建（首次 seed）→ 忽略后自动创建
  try {
    await removeWhere(db, RELATIONS, { seeded: true });
    // 用户手工建立在种子猫上的关系也要清：种子猫会删除重建，旧关系会变成孤儿。
    if (db.command && db.command.in) {
      await removeWhere(db, RELATIONS, { aId: db.command.in(seedCatIds) });
      await removeWhere(db, RELATIONS, { bId: db.command.in(seedCatIds) });
    } else {
      for (const catId of seedCatIds) {
        await removeWhere(db, RELATIONS, { aId: catId });
        await removeWhere(db, RELATIONS, { bId: catId });
      }
    }
  } catch (e) {
    /* 集合不存在 */
  }
  await ensureCollection(db, RELATIONS);

  for (const cat of cats) {
    await db.collection(CATS).add({ data: cat });
  }
  for (const comment of comments) {
    await db.collection(COMMENTS).add({ data: comment });
  }
  for (const relation of relations) {
    await db.collection(RELATIONS).add({ data: relation });
  }
  await db.collection(CONFIG).doc('app').update({ data: { seededAt: now } });

  return { cats: cats.length, comments: comments.length, relations: relations.length };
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
  // v2 新集合：不存在 / 清理失败返回 -1，不阻塞 reset
  const relations = await clearRelations(db);
  let favorites = 0;
  try {
    favorites = await removeWhere(db, FAVORITES, { _id: exists });
  } catch (e) {
    favorites = -1;
  }
  return { removed: { cats, comments, likes, relations, favorites } };
}

module.exports = { seed, reset };
