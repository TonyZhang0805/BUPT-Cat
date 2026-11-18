'use strict';

// owner 维护 action（PRD §5.1 / §7）：ensureCollections —— 幂等创建缺失集合。
// 云函数部署后由 owner 在「用户管理 → 配置」手动触发；新集合权限保持「所有用户不可读写」。

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const { ensureCollections: createMissingCollections } = require('../lib/bootstrap');
const { currentMonth, isValidMonth } = require('../lib/photo-month');
const { mutateCat } = require('../lib/cat-store');
const { fetchAll } = require('../lib/db-util');

const CATS = 'cats';
const LIKES = 'cat_likes';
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
async function reconcileLikes({ db, user }) {
  if (!isOwner(user)) throw new ApiError('FORBIDDEN', 'err.owner.only');

  const users = await fetchAll(db, USERS, {});
  const userIds = new Set(users.map((row) => row && row._id).filter(Boolean));
  const cats = await fetchAll(db, CATS, {});
  const catById = new Map(cats.filter((cat) => cat && cat._id).map((cat) => [cat._id, cat]));
  // 软删文档上的点赞同样不可达，按孤儿处理（否则删猫后的测试点赞会永远残留）
  const activeCatIds = new Set(
    cats.filter((cat) => cat && cat._id && cat.deleted !== true).map((cat) => cat._id)
  );
  const rows = await fetchAll(db, LIKES, {});

  const staleUserRows = [];
  const orphanCatRows = [];
  const validRows = [];
  rows.forEach((row) => {
    if (!row) return;
    if (!row.userId || !userIds.has(row.userId)) {
      staleUserRows.push(row);
      return;
    }
    if (!row.catId || !activeCatIds.has(row.catId)) {
      orphanCatRows.push(row);
      return;
    }
    validRows.push(row);
  });

  let removedStaleUserLikes = 0;
  let removedOrphanCatLikes = 0;
  const removeRow = async (row, counter) => {
    if (!row || !row._id) return;
    try {
      await db.collection(LIKES).doc(row._id).remove();
      if (counter === 'user') removedStaleUserLikes += 1;
      else removedOrphanCatLikes += 1;
    } catch (e) {
      /* 已不存在视为已清理 */
    }
  };
  for (const row of staleUserRows) await removeRow(row, 'user');
  for (const row of orphanCatRows) await removeRow(row, 'cat');

  const sums = new Map();
  validRows.forEach((row) => {
    const count = Number(row.count) || 0;
    if (count > 0) sums.set(row.catId, (sums.get(row.catId) || 0) + count);
  });

  let catsAdjusted = 0;
  let beforeTotal = 0;
  let afterTotal = 0;
  for (const cat of cats) {
    if (!cat || !cat._id) continue;
    beforeTotal += Math.max(0, Number(cat.likeTotal) || 0);
    const next = Math.max(0, sums.get(cat._id) || 0);
    afterTotal += next;
    if ((Number(cat.likeTotal) || 0) !== next) {
      catsAdjusted += 1;
      try {
        await db.collection(CATS).doc(cat._id).update({
          data: { likeTotal: next, updatedAt: Date.now() },
        });
      } catch (e) {
        catsAdjusted -= 1;
        /* 单只猫写失败不影响其它猫对账 */
      }
    }
  }

  return {
    users: userIds.size,
    likesScanned: rows.length,
    removedStaleUserLikes,
    removedOrphanCatLikes,
    catsChecked: cats.length,
    catsAdjusted,
    beforeTotal,
    afterTotal,
  };
}

module.exports = { ensureCollections, backfillPhotoMonths, reconcileLikes };

