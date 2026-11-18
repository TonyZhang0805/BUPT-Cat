'use strict';

const { ApiError } = require('../lib/respond');
const { projectCat } = require('../lib/project');
const { resolveCover, coverFileId, tabFilter, normalizeSort, sortCats } = require('../lib/cats-util');
const { relationsForCat } = require('../lib/relations');

const CATS = 'cats';
const LIKES = 'cat_likes';
const FAVORITES = 'cat_favorites';
const MAX_LIMIT = 100;
const OPTION_CAMPUSES = ['all', 'xitucheng', 'shahe'];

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

async function readFavorite(db, userId, catId) {
  if (!userId || !catId) return null;
  try {
    const res = await db.collection(FAVORITES).doc(`${userId}_${catId}`).get();
    return (res && res.data) || null;
  } catch (e) {
    return null; // 集合不存在 / 没收藏过
  }
}

// v2 收藏：给列表补 myFavorited（未登录 / 集合不存在一律 false）
async function attachMyFavorites(db, userId, cats) {
  const base = (cats || []).map((cat) => Object.assign({}, cat, { myFavorited: false }));
  if (!userId || !base.length) return base;
  const ids = base.map((cat) => cat._id);
  const cmd = db.command || {};
  const cond = ids.length === 1 ? ids[0] : cmd.in ? cmd.in(ids) : ids;
  let rows = [];
  try {
    const res = await db.collection(FAVORITES).where({ userId, catId: cond }).limit(MAX_LIMIT).get();
    rows = (res && res.data) || [];
  } catch (e) {
    rows = []; // 集合还没建：按未收藏处理
  }
  const favorited = new Set(rows.map((row) => row.catId));
  return base.map((cat) => Object.assign({}, cat, { myFavorited: favorited.has(cat._id) }));
}

async function listCats({ db, user, payload }) {
  const tab = payload.tab || 'xitucheng';
  const sort = normalizeSort(payload.sort);
  const where = { ...tabFilter(tab), status: 'approved', deleted: false };

  const res = await db.collection(CATS).where(where).limit(MAX_LIMIT).get();
  const role = user && user.role;
  const viewerId = user && user._id;
  const cats = sortCats(res && res.data ? res.data : [], sort).map((cat) =>
    projectCat(cat, role, viewerId)
  );
  const withLikes = await attachMyLikeCount(db, user && user._id, cats);
  return { cats: await attachMyFavorites(db, user && user._id, withLikes), tab, sort };
}

// 审核详情要按 uploaderId 解析出真正的上传者昵称（照片上传时未必已设置自定义昵称，
// uploaderNickname 可能为 null）。读 users 失败按空处理，不阻塞审核详情。
async function fetchUserNames(db, ids) {
  const uniq = [];
  (ids || []).forEach((id) => {
    if (id && uniq.indexOf(id) < 0) uniq.push(id);
  });
  const map = new Map();
  if (!uniq.length) return map;
  try {
    const cmd = db.command || {};
    const res = await db
      .collection('users')
      .where({ _id: cmd.in ? cmd.in(uniq) : uniq })
      .limit(MAX_LIMIT)
      .get();
    ((res && res.data) || []).forEach((u) => {
      if (u && u._id) map.set(u._id, u.nickname || u.username || '');
    });
  } catch (e) {
    /* 用户表读失败：退化为照片自带的 uploaderNickname */
  }
  return map;
}

async function getCat({ db, user, payload }) {
  const cat = await findCat(db, payload.id);
  const isAdminUser = user && (user.role === 'admin' || user.role === 'owner');
  if (!cat || cat.deleted || (cat.status !== 'approved' && !isAdminUser)) {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }
  // audit 只对管理员生效：审核详情页要看到待审照片/待审档案原始内容；
  // 公开页面不传，待审照片只对上传者本人可见（见 lib/project photoVisible）。
  const audit = !!(isAdminUser && payload && payload.audit === true);
  const projected = projectCat(cat, user && user.role, user && user._id, { audit });
  if (audit) {
    const names = await fetchUserNames(db, (projected.photos || []).map((p) => p.uploaderId));
    projected.photos = (projected.photos || []).map((photo) =>
      Object.assign({}, photo, {
        uploaderName: names.get(photo.uploaderId) || photo.uploaderNickname || '',
      })
    );
  }
  const like = user ? await readLike(db, user._id, cat._id) : null;
  projected.myLikeCount = (like && like.count) || 0;
  projected.myFavorited = user ? (await readFavorite(db, user._id, cat._id)) !== null : false;
  const relations = await relationsForCat(db, cat);
  return { cat: projected, coverPhotoId: resolveCover(projected.photos, cat.coverPhotoId), relations };
}

// 关系编辑弹层的候选猫（PRD §3.2）：已通过、未删除（含失踪/喵星），可按校区筛
async function listCatOptions({ db, payload }) {
  const rawCampus = payload && payload.campus !== undefined && payload.campus !== null ? payload.campus : 'all';
  if (OPTION_CAMPUSES.indexOf(rawCampus) < 0) {
    throw new ApiError('VALIDATION', 'err.cat.campusInvalid');
  }
  const where = { status: 'approved', deleted: false };
  if (rawCampus !== 'all') where.campus = rawCampus;

  const res = await db.collection(CATS).where(where).limit(MAX_LIMIT).get();
  const cats = ((res && res.data) || [])
    .filter((cat) => cat && cat._id && !cat.deleted && cat.status === 'approved')
    .map((cat) => ({
      _id: cat._id,
      name: cat.name || '',
      campus: cat.campus,
      sex: cat.sex === undefined ? null : cat.sex,
      breed: cat.breed === undefined ? null : cat.breed,
      coverFileId: coverFileId(cat.photos, cat.coverPhotoId),
    }))
    .sort((a, b) => {
      const an = String(a.name);
      const bn = String(b.name);
      if (an < bn) return -1;
      if (an > bn) return 1;
      return String(a._id).localeCompare(String(b._id));
    });
  return { cats };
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
  let likeTotal;
  try {
    likeTotal = await bumpLikeTotal(db, cat._id, 1);
  } catch (e) {
    // 明细 +1 成功但总数写失败：回滚明细，避免 count 与 likeTotal 永久差 1
    const dec = db.command && db.command.inc ? db.command.inc(-1) : -1;
    try {
      await db
        .collection(LIKES)
        .where({ _id: `${user._id}_${cat._id}`, count })
        .update({ data: { count: dec } });
    } catch (err) {
      console.error('[api] like rollback failed', err);
    }
    throw e;
  }
  return { count, likeTotal };
}

// 取消赞：只能取消自己点过的数量（点几次最多取消几次），不允许把 likeTotal 扣成负数
// 喵星猫同样可以取消赞。
// 并发安全：以读到的 count 作为更新条件做「条件自减」，只有真正减成功才扣 likeTotal；
// 两个请求同时取消最后一个赞时，只有一个能命中 count=1，另一个重试后读到 0 直接返回。
async function unlike({ db, user, payload }) {
  const cat = await findCat(db, payload.catId);
  if (!cat || cat.deleted || cat.status !== 'approved') {
    throw new ApiError('NOT_FOUND', 'err.cat.notFound');
  }

  const likeId = `${user._id}_${cat._id}`;
  const dec = db.command && db.command.inc ? db.command.inc(-1) : -1;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await readLike(db, user._id, cat._id);
    if (!existing || !(existing.count > 0)) {
      // 没有可取消的赞：返回当前真实值，不动 likeTotal
      const fresh = await findCat(db, cat._id);
      return { count: 0, likeTotal: (fresh && fresh.likeTotal) || 0 };
    }
    // existing 可能是内存假 db 返回的活引用，update 后 count 会变；先记下更新前的值
    const previous = existing.count;
    const res = await db
      .collection(LIKES)
      .where({ _id: likeId, count: previous })
      .update({ data: { count: dec } });
    const updated = (res && res.stats && res.stats.updated) || 0;
    if (updated === 1) {
      try {
        return { count: previous - 1, likeTotal: await bumpLikeTotal(db, cat._id, -1) };
      } catch (e) {
        // 总数写失败：把 count 加回去，保持明细与总数一致
        const inc = db.command && db.command.inc ? db.command.inc(1) : 1;
        try {
          await db
            .collection(LIKES)
            .where({ _id: likeId, count: previous - 1 })
            .update({ data: { count: inc } });
        } catch (err) {
          console.error('[api] unlike rollback failed', err);
        }
        throw e;
      }
    }
    // 条件不命中 = 并发改了 count，重读后重试
  }
  // 连续冲突（极端情况）：返回当前状态且不扣 likeTotal，用户再点一次即可
  const existing = await readLike(db, user._id, cat._id);
  const fresh = await findCat(db, cat._id);
  return {
    count: existing && existing.count > 0 ? existing.count : 0,
    likeTotal: (fresh && fresh.likeTotal) || 0,
  };
}

module.exports = {
  listCats,
  getCat,
  listCatOptions,
  like,
  unlike,
  findCat,
  readFavorite,
  attachMyLikeCount,
  attachMyFavorites,
  MAX_LIMIT,
};
