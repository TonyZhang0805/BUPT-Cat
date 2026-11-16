'use strict';

// 云数据库单次 remove 有条数上限，循环删到没有匹配为止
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

module.exports = { removeWhere };
