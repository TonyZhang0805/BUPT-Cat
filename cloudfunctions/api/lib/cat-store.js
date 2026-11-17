'use strict';

// cats 文档并发写入工具。
// 背景（2026-11-18 owner 反馈）：一次提交上传 9 张照片，详情页只显示 8 张。
// 根因是 v2.5 把客户端上传改成 3 路并发后，云函数 uploadPhoto 仍是
// 「读整条 cats.photos → 追加一张 → 把整个数组写回」：两个请求同时读到同一份数组时，
// 后写回的把先写回的照片覆盖掉。审核 / 删除 / 替换 / 编辑提交也都在整段读-改-写 photos，
// 和并发上传交错时同样会丢照片。
//
// 这里的做法：
// 1. 追加照片用云数据库原子操作 db.command.push（+ photosVersion 原子自增），不经过读-改-写；
// 2. 其它修改 photos 的路径用「乐观锁 + 重试」：以 photosVersion 为版本号，带版本条件写回，
//    条件不满足说明别人刚改过，重读最新文档重算一次再写，把「悄悄丢数据」变成「重试后正确」。

const { ApiError } = require('./respond');

const CATS = 'cats';
const MAX_RETRIES = 6;

async function findCat(db, id) {
  try {
    const res = await db.collection(CATS).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

// 并发版本号：每次修改 photos 都 +1。老数据（2026-11-18 之前）没有这个字段，按存在性判断。
function photoVersionOf(cat) {
  return cat && typeof cat.photosVersion === 'number' ? cat.photosVersion : 0;
}

function versionCondition(db, cat) {
  if (cat && typeof cat.photosVersion === 'number') {
    return { _id: cat._id, photosVersion: cat.photosVersion };
  }
  const command = db && db.command;
  return { _id: cat._id, photosVersion: command && command.exists ? command.exists(false) : null };
}

// 带版本条件的更新：返回受影响行数（0 = 版本冲突，需要重试）
async function conditionalUpdate(db, cat, data) {
  const collection = db.collection(CATS);
  if (typeof collection.where === 'function') {
    const query = collection.where(versionCondition(db, cat));
    if (query && typeof query.update === 'function') {
      const res = await query.update({ data });
      return (res && res.stats && res.stats.updated) || 0;
    }
  }
  // 老单测的极薄假 db 没有 where().update：退化为按 _id 更新（单线程场景等价）
  const res = await collection.doc(cat._id).update({ data });
  return (res && res.stats && res.stats.updated) || 0;
}

// mutate(cat) 返回：
//   null                    → 无需写库（幂等跳过）
//   { data?, result? }      → data 合并进文档；result 原样返回给调用方
//   { result } 无 data      → 不写库，只回传结果
// mutate 里抛的 ApiError 原样抛给调用方。
// 返回 { ok, notFound, changed, cat, result }。
async function mutateCat(db, catId, mutate, options) {
  const retries = Math.max(1, Number((options && options.retries) || MAX_RETRIES));
  for (let attempt = 0; attempt < retries; attempt += 1) {
    const cat = await findCat(db, catId);
    if (!cat || cat.deleted) return { ok: false, notFound: true, changed: false, cat: null, result: null };
    const plan = typeof mutate === 'function' ? mutate(cat) : null;
    if (!plan) return { ok: true, changed: false, cat, result: null };
    if (!plan.data) return { ok: true, changed: false, cat, result: plan.result || null };
    const data = Object.assign({}, plan.data, {
      updatedAt: Date.now(),
      photosVersion: photoVersionOf(cat) + 1,
    });
    const updated = await conditionalUpdate(db, cat, data);
    if (updated === 1) {
      return { ok: true, changed: true, cat: Object.assign({}, cat, data), result: plan.result || null };
    }
  }
  throw new ApiError('CONFLICT', 'err.common.busy');
}

// 原子追加一张照片（并发上传的正确做法）：不读 photos 数组，交给云数据库 $push。
// extra：要跟照片一起原子写入的其它字段（例如首张 approved 照片顺带生成的封面）。
// 返回 null 表示当前 db 没有 command.push（极薄假 db / 老 SDK），由调用方回退。
async function appendPhoto(db, catId, photo, extra) {
  const command = db && db.command;
  if (!command || typeof command.push !== 'function') return null;
  const now = Date.now();
  const data = Object.assign({}, extra || {}, { photos: command.push([photo]), updatedAt: now });
  if (typeof command.inc === 'function') data.photosVersion = command.inc(1);
  const res = await db.collection(CATS).doc(catId).update({ data });
  return {
    ok: !!(res && res.stats && res.stats.updated === 1),
    updatedAt: now,
  };
}

module.exports = {
  CATS,
  findCat,
  photoVersionOf,
  versionCondition,
  conditionalUpdate,
  mutateCat,
  appendPhoto,
};
