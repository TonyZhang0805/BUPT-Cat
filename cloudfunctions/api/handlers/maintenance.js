'use strict';

// owner 维护 action（PRD §5.1 / §7）：ensureCollections —— 幂等创建缺失集合。
// 云函数部署后由 owner 在「用户管理 → 配置」手动触发；新集合权限保持「所有用户不可读写」。

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const { ensureCollections: createMissingCollections } = require('../lib/bootstrap');
const { currentMonth, isValidMonth } = require('../lib/photo-month');
const { mutateCat } = require('../lib/cat-store');

const CATS = 'cats';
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

module.exports = { ensureCollections, backfillPhotoMonths };
