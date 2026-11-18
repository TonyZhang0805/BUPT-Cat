'use strict';

// owner 维护 action（PRD §5.1 / §7）：ensureCollections —— 幂等创建缺失集合。
// 云函数部署后由 owner 在「用户管理 → 配置」手动触发；新集合权限保持「所有用户不可读写」。

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const { ensureCollections: createMissingCollections } = require('../lib/bootstrap');
const { currentMonth, isValidMonth } = require('../lib/photo-month');
const { mutateCat } = require('../lib/cat-store');
const { fetchAll, updateWhere } = require('../lib/db-util');

const CATS = 'cats';
const LIKES = 'cat_likes';
const FAVORITES = 'cat_favorites';
const COMMENTS = 'comments';
const USERS = 'users';
const PAGE_SIZE = 100;

async function ensureCollections({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');
  return createMissingCollections(db);
}

// v2.2 一次性迁移：给所有照片补 takenMonth（默认当前月）。
// owner-only、幂等；已合法的 takenMonth 原样保留。返回 {month, updatedCats, updatedPhotos}。
// 分页 limit 100 + skip，避免超过 100 只猫时漏数据。
async function backfillPhotoMonths({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');
  const month = currentMonth();
  let skip = 0;
  let updatedCats = 0;
  let updatedPhotos = 0;
  for (;;) {
    const res = await db
      .collection(CATS)
      .where({ deleted: false })
      .orderBy('_id', 'asc')
      .skip(skip)
      .limit(PAGE_SIZE)
      .get();
    const rows = (res && res.data) || [];
    for (const cat of rows) {
      // 迁移也会整段写 photos，走乐观锁：迁移期间用户上传/审核照片不会被覆盖丢失
      const out = await mutateCat(db, cat._id, (fresh) => {
        const photos = Array.isArray(fresh.photos) ? fresh.photos : [];
        if (!photos.length) return null;
        let changed = 0;
        const next = photos.map((photo) => {
          if (!photo || isValidMonth(photo.takenMonth)) return photo;
          changed += 1;
          return { ...photo, takenMonth: month };
        });
        if (!changed) return null;
        return { data: { photos: next }, result: { changed } };
      });
      if (!out.ok || !out.changed) continue;
      updatedPhotos += out.result.changed;
      updatedCats += 1;
    }
    if (rows.length < PAGE_SIZE) break;
    skip += rows.length;
  }
  return { month, updatedCats, updatedPhotos };
}


// 点赞数据对账（owner-only，幂等）：
// 1) 删除 userId 已不在 users 表的残留点赞行（历史测试账号/注销残留）；
// 2) 删除 catId 已不存在/已物理删除的点赞行；
// 3) 用剩余 cat_likes 的 count 之和重算每只猫 likeTotal。
// 这样「所有用户都取消赞」时 likeTotal 必为 0；现存用户的真实点赞（含 owner/体验用户）
// 原样保留。返回 {users, likesScanned, removedStaleUserLikes, removedOrphanCatLikes,
// catsChecked, catsAdjusted, beforeTotal, afterTotal}。
// 文档是否存在：true/false，读失败返回 null（未知 → 调用方保守不删）
async function docState(db, collection, id) {
  if (!id) return false;
  try {
    const res = await db.collection(collection).doc(id).get();
    return res && res.data ? res.data : false;
  } catch (e) {
    const msg = String((e && (e.errMsg || e.message)) || '');
    if (/not exist|not found|不存在|-502004/i.test(msg)) return false;
    return null;
  }
}

function likeDocId(userId, catId) {
  return `${userId}_${catId}`;
}

// 点赞数据对账（owner-only，幂等、并发安全）：
// 1) 删除 userId 已不在 users 表的残留点赞行（删除前二次确认，避免误删对账窗口内新注册用户的赞）；
// 2) 删除 catId 不存在 / 已软删 / 非 approved 猫的孤儿点赞行；
// 3) 删除 count<=0 的无效行；迁移 _id 非 `userId_catId` 的历史行；
// 4) 用剩余 cat_likes 的 count 之和重算每只猫 likeTotal：按「目标值 - 快照值」原子 inc，
//    避免对账窗口内新增的 like/unlike 被绝对值覆盖。
// 现存用户的真实点赞（含 owner/体验用户）原样保留。
async function reconcileLikes({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');

  const users = await fetchAll(db, USERS, {});
  const userIds = new Set(users.map((row) => row && row._id).filter(Boolean));
  const cats = await fetchAll(db, CATS, {});
  const activeCat = (cat) => !!cat && cat.deleted !== true && cat.status === 'approved';
  const activeCatIds = new Set(
    cats.filter((cat) => cat && cat._id && activeCat(cat)).map((cat) => cat._id)
  );
  const rows = await fetchAll(db, LIKES, {});

  let removedStaleUserLikes = 0;
  let removedOrphanCatLikes = 0;
  let removedZeroCountLikes = 0;
  let migratedLegacyRows = 0;
  let legacyRowsUnmigrated = 0;
  let unknownReads = 0;
  const validRows = [];

  for (const row of rows) {
    if (!row || !row._id) continue;
    // 删除前二次确认：快照之后新注册的用户/新通过并点赞的猫不能当残留删掉（并发安全）
    let userOk = !!row.userId && userIds.has(row.userId);
    let unknownUser = false;
    if (!userOk && row.userId) {
      const fresh = await docState(db, USERS, row.userId);
      if (fresh === null) {
        // 读失败：既不能删也不能漏算——保留该行并计入求和（fail-closed）
        userOk = true;
        unknownUser = true;
      } else {
        userOk = !!fresh;
      }
    }
    if (!userOk) {
      try {
        await db.collection(LIKES).doc(row._id).remove();
        removedStaleUserLikes += 1;
      } catch (e) {
        /* 已不存在视为已清理 */
      }
      continue;
    }

    let catOk = !!row.catId && activeCatIds.has(row.catId);
    let unknownCat = false;
    if (!catOk && row.catId) {
      // 二次确认：对账窗口内刚通过的新猫也可能已被点赞，不能按旧快照当孤儿删掉
      const freshCat = await docState(db, CATS, row.catId);
      if (freshCat === null) {
        catOk = true; // 读失败：保留并计数，不能把有效行漏出总和
        unknownCat = true;
      } else {
        catOk = activeCat(freshCat);
      }
    }
    if (!catOk) {
      try {
        await db.collection(LIKES).doc(row._id).remove();
        removedOrphanCatLikes += 1;
      } catch (e) {
        /* 已不存在视为已清理 */
      }
      continue;
    }

    if (unknownUser || unknownCat) unknownReads += 1;
    const count = Number(row.count) || 0;
    if (count <= 0) {
      try {
        await db.collection(LIKES).doc(row._id).remove();
        removedZeroCountLikes += 1;
      } catch (e) {
        /* ignore */
      }
      continue;
    }

    // 历史行 _id 不是 userId_catId 时迁移成复合主键，否则 unlike/myLikeCount 永远找不到它
    const expectedId = likeDocId(row.userId, row.catId);
    if (row._id !== expectedId) {
      try {
        await db.collection(LIKES).add({
          data: {
            _id: expectedId,
            userId: row.userId,
            catId: row.catId,
            count,
            createdAt: row.createdAt || Date.now(),
          },
        });
        await db.collection(LIKES).doc(row._id).remove();
        migratedLegacyRows += 1;
        validRows.push({ ...row, _id: expectedId, count });
        continue;
      } catch (e) {
        legacyRowsUnmigrated += 1;
      }
    }
    validRows.push({ ...row, count });
  }

  const sums = new Map();
  validRows.forEach((row) => {
    sums.set(row.catId, (sums.get(row.catId) || 0) + (Number(row.count) || 0));
  });

  const inc = db.command && db.command.inc;
  let catsAdjusted = 0;
  let beforeTotal = 0;
  for (const cat of cats) {
    if (!cat || !cat._id) continue;
    const beforeValue = Math.max(0, Number(cat.likeTotal) || 0);
    beforeTotal += beforeValue;
    const next = Math.max(0, sums.get(cat._id) || 0);
    if (beforeValue === next) continue;
    catsAdjusted += 1;
    try {
      // 原子 inc（增量基于快照）：对账窗口内新 like/unlike 造成的增量不会被覆盖
      const data = inc
        ? { likeTotal: inc(next - beforeValue), updatedAt: Date.now() }
        : { likeTotal: next, updatedAt: Date.now() };
      await db.collection(CATS).doc(cat._id).update({ data });
    } catch (e) {
      catsAdjusted -= 1;
      /* 单只猫写失败不影响其它猫对账 */
    }
  }

  // 重新汇总返回真实 afterTotal（对账期间可能有并发写入）
  const freshCats = await fetchAll(db, CATS, {});
  const afterTotal = freshCats.reduce((sum, cat) => sum + Math.max(0, Number(cat.likeTotal) || 0), 0);

  return {
    users: userIds.size,
    likesScanned: rows.length,
    removedStaleUserLikes,
    removedOrphanCatLikes,
    removedZeroCountLikes,
    migratedLegacyRows,
    legacyRowsUnmigrated,
    unknownReads,
    catsChecked: cats.length,
    catsAdjusted,
    beforeTotal,
    afterTotal,
  };
}

// 收藏数据对账（owner-only，幂等）：清理不存在用户/不存在或非 approved 猫的收藏行，
// 并按剩余 cat_favorites 行数重算 favoriteTotal（同样用原子 inc 增量，避免覆盖并发收藏）。
async function reconcileFavorites({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');

  const users = await fetchAll(db, USERS, {});
  const userIds = new Set(users.map((row) => row && row._id).filter(Boolean));
  const cats = await fetchAll(db, CATS, {});
  const activeCat = (cat) => !!cat && cat.deleted !== true && cat.status === 'approved';
  const activeCatIds = new Set(
    cats.filter((cat) => cat && cat._id && activeCat(cat)).map((cat) => cat._id)
  );
  let rows = [];
  try {
    rows = await fetchAll(db, FAVORITES, {});
  } catch (e) {
    rows = [];
  }

  let removedStaleUserFavorites = 0;
  let removedOrphanCatFavorites = 0;
  const validRows = [];
  for (const row of rows) {
    if (!row || !row._id) continue;
    let userOk = !!row.userId && userIds.has(row.userId);
    if (!userOk && row.userId) {
      const fresh = await docState(db, USERS, row.userId);
      if (fresh === null) userOk = true; // 读失败：保留并计数
      else userOk = !!fresh;
    }
    if (!userOk) {
      try {
        await db.collection(FAVORITES).doc(row._id).remove();
        removedStaleUserFavorites += 1;
      } catch (e) {
        /* ignore */
      }
      continue;
    }
    let catOk = !!row.catId && activeCatIds.has(row.catId);
    if (!catOk && row.catId) {
      const freshCat = await docState(db, CATS, row.catId);
      if (freshCat === null) catOk = true; // 读失败：保留并计数
      else catOk = activeCat(freshCat);
    }
    if (!catOk) {
      try {
        await db.collection(FAVORITES).doc(row._id).remove();
        removedOrphanCatFavorites += 1;
      } catch (e) {
        /* ignore */
      }
      continue;
    }
    validRows.push(row);
  }

  const sums = new Map();
  validRows.forEach((row) => sums.set(row.catId, (sums.get(row.catId) || 0) + 1));

  const inc = db.command && db.command.inc;
  let catsAdjusted = 0;
  let beforeTotal = 0;
  for (const cat of cats) {
    if (!cat || !cat._id) continue;
    const beforeValue = Math.max(0, Number(cat.favoriteTotal) || 0);
    beforeTotal += beforeValue;
    const next = Math.max(0, sums.get(cat._id) || 0);
    if (beforeValue === next) continue;
    catsAdjusted += 1;
    try {
      const data = inc
        ? { favoriteTotal: inc(next - beforeValue), updatedAt: Date.now() }
        : { favoriteTotal: next, updatedAt: Date.now() };
      await db.collection(CATS).doc(cat._id).update({ data });
    } catch (e) {
      catsAdjusted -= 1;
    }
  }

  const freshCats = await fetchAll(db, CATS, {});
  const afterTotal = freshCats.reduce(
    (sum, cat) => sum + Math.max(0, Number(cat.favoriteTotal) || 0),
    0
  );
  return {
    users: userIds.size,
    favoritesScanned: rows.length,
    removedStaleUserFavorites,
    removedOrphanCatFavorites,
    catsChecked: cats.length,
    catsAdjusted,
    beforeTotal,
    afterTotal,
  };
}

// 清理历史软删猫上仍可见的评论（一次性/幂等）：deleteCat 现在会软删评论，
// 但历史数据里可能残留 deleted:false 的评论行。
async function cleanupDeletedCatComments({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');
  const deletedCats = await fetchAll(db, CATS, { deleted: true });
  let comments = 0;
  for (const cat of deletedCats) {
    if (!cat || !cat._id) continue;
    comments += await updateWhere(
      db,
      COMMENTS,
      { catId: cat._id, deleted: false },
      { deleted: true, updatedAt: Date.now() }
    );
  }
  return { deletedCats: deletedCats.length, comments };
}

module.exports = {
  ensureCollections,
  backfillPhotoMonths,
  reconcileLikes,
  reconcileFavorites,
  cleanupDeletedCatComments,
};


