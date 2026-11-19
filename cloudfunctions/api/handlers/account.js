'use strict';

const { ApiError } = require('../lib/respond');
const { isOwner } = require('../lib/auth');
const {
  hashPassword,
  randomSalt,
  validateUsername,
  validatePassword,
  projectUser,
} = require('../lib/auth-util');
const { removeWhere, fetchAll, updateWhere, isMissingCollectionError } = require('../lib/db-util');
const { mutateCat } = require('../lib/cat-store');
const { deleteCloudFiles } = require('../lib/cloud-files');
const { nextCover } = require('../lib/cats-util');
const { removeRelationsForCat } = require('../lib/relations');

const USERS = 'users';
const COMMENTS = 'comments';
const CATS = 'cats';
const LIKES = 'cat_likes';
const FAVORITES = 'cat_favorites';
// R8：注销时级联清理 AI 个人数据（ai-http 独有集合；集合不存在时按 0 处理）
const AI_COLLECTIONS = ['ai_messages', 'ai_sessions', 'ai_cache', 'ai_usage'];
const MAX_LIMIT = 100;

async function findOne(db, collection, where) {
  const res = await db.collection(collection).where(where).limit(1).get();
  return (res && res.data && res.data[0]) || null;
}

async function findById(db, collection, id) {
  try {
    const res = await db.collection(collection).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function updateUser(db, userId, data) {
  await db.collection(USERS).doc(userId).update({ data });
}

// 首次设置用户名密码：微信注册的账号在「我的 → 用户名与密码」里补设。
// 用户名设为全站唯一且设置后不可改（它是登录名，改了旧登录名就失效）。
async function setCredentials({ db, user, payload }) {
  if (user.username) throw new ApiError('CONFLICT', 'err.account.usernameSet');

  const username = validateUsername(payload.username);
  if (!username) throw new ApiError('VALIDATION', 'err.auth.usernameInvalid');
  const password = validatePassword(payload.password);
  if (!password) throw new ApiError('VALIDATION', 'err.auth.passwordTooWeak');

  const existing = await findOne(db, USERS, { username });
  if (existing && existing._id !== user._id) {
    throw new ApiError('CONFLICT', 'err.auth.usernameTaken');
  }

  const salt = randomSalt();
  const data = { username, salt, passwordHash: hashPassword(password, salt) };
  await updateUser(db, user._id, data);
  return { user: projectUser({ ...user, ...data }) };
}

// 修改密码：绑定了微信的账号免原密码（微信身份已证明是本人在操作）；
// 账号密码注册且未绑定微信的账号必须先验原密码（设计要求）。
async function changePassword({ db, user, payload }) {
  if (!user.username || !user.passwordHash || !user.salt) {
    throw new ApiError('CONFLICT', 'err.account.noPassword');
  }
  const password = validatePassword(payload.password);
  if (!password) throw new ApiError('VALIDATION', 'err.auth.passwordTooWeak');

  if (!user.openid) {
    const oldPassword = typeof payload.oldPassword === 'string' ? payload.oldPassword : '';
    if (!oldPassword || hashPassword(oldPassword, user.salt) !== user.passwordHash) {
      throw new ApiError('VALIDATION', 'err.account.oldPasswordWrong');
    }
  }

  const salt = randomSalt();
  const data = { salt, passwordHash: hashPassword(password, salt) };
  await updateUser(db, user._id, data);
  return { user: projectUser({ ...user, ...data }) };
}

// 注销账号：总管理员禁止；其余账号删用户文档 + 清理个人痕迹。
// 猫档案/评论是社区内容：评论软删（不再展示），待审投稿撤回，
// 已通过的档案保留但解除提交者关联；点赞记录删除并把 likeTotal 扣回。
async function deleteAccount({ db, cloud, user }) {
  if (isOwner(user)) throw new ApiError('FORBIDDEN', 'err.account.ownerCannotDelete');

  const now = Date.now();

  let likeRows = [];
  try {
    // 分页取全量：以前 limit(100)，注销 >100 条点赞时只回补前 100 只猫的 likeTotal
    likeRows = await fetchAll(db, LIKES, { userId: user._id });
  } catch (e) {
    likeRows = [];
  }
  const likedPerCat = {};
  likeRows.forEach((row) => {
    if (!row || !row.catId) return;
    likedPerCat[row.catId] = (likedPerCat[row.catId] || 0) + (row.count || 0);
  });

  let likes = 0;
  try {
    likes = await removeWhere(db, LIKES, { userId: user._id });
  } catch (e) {
    likes = 0;
  }
  // 以「删除后实际剩余明细」为准计算每只猫真正减少了多少赞：
  // 清理失败/部分失败时不扣计数，并发点赞也不会被绝对值覆盖（只原子扣自己的部分）。
  let remainingLikePerCat = {};
  try {
    const remaining = await fetchAll(db, LIKES, { userId: user._id });
    remaining.forEach((row) => {
      if (!row || !row.catId) return;
      remainingLikePerCat[row.catId] = (remainingLikePerCat[row.catId] || 0) + (row.count || 0);
    });
  } catch (e) {
    // 复核读失败：若 removeWhere 已按预期删完全部快照行，则退化为按快照扣（否则明细/总数会静默偏高）
    remainingLikePerCat = likes === likeRows.length ? {} : null;
    if (!remainingLikePerCat) console.error('[api] deleteAccount remaining likes read failed', e);
  }
  if (remainingLikePerCat) {
    const inc = db.command && db.command.inc;
    for (const catId of Object.keys(likedPerCat)) {
      const removed = likedPerCat[catId] - (remainingLikePerCat[catId] || 0);
      if (removed <= 0) continue;
      const cat = await findById(db, CATS, catId);
      if (!cat) continue;
      try {
        const data = inc
          ? { likeTotal: inc(-removed), updatedAt: now }
          : { likeTotal: Math.max(0, (cat.likeTotal || 0) - removed), updatedAt: now };
        await db.collection(CATS).doc(catId).update({ data });
      } catch (e) {
        /* 单只猫计数回退失败不影响注销 */
      }
    }
  }

  // v2 收藏：删除该用户的收藏并按猫扣回 favoriteTotal（与点赞同理）
  let favoriteRows = [];
  try {
    favoriteRows = await fetchAll(db, FAVORITES, { userId: user._id });
  } catch (e) {
    favoriteRows = [];
  }
  const favoritePerCat = {};
  favoriteRows.forEach((row) => {
    if (!row || !row.catId) return;
    favoritePerCat[row.catId] = (favoritePerCat[row.catId] || 0) + 1;
  });
  let favorites = 0;
  try {
    favorites = await removeWhere(db, FAVORITES, { userId: user._id });
  } catch (e) {
    favorites = 0;
  }
  // 同点赞：以删除后实际剩余行数为准，只原子扣自己真正删掉的部分
  let remainingFavoritePerCat = {};
  try {
    const remaining = await fetchAll(db, FAVORITES, { userId: user._id });
    remaining.forEach((row) => {
      if (!row || !row.catId) return;
      remainingFavoritePerCat[row.catId] = (remainingFavoritePerCat[row.catId] || 0) + 1;
    });
  } catch (e) {
    remainingFavoritePerCat = favorites === favoriteRows.length ? {} : null;
    if (!remainingFavoritePerCat) console.error('[api] deleteAccount remaining favorites read failed', e);
  }
  if (remainingFavoritePerCat) {
    const inc = db.command && db.command.inc;
    for (const catId of Object.keys(favoritePerCat)) {
      const removed = favoritePerCat[catId] - (remainingFavoritePerCat[catId] || 0);
      if (removed <= 0) continue;
      const cat = await findById(db, CATS, catId);
      if (!cat) continue;
      try {
        const data = inc
          ? { favoriteTotal: inc(-removed), updatedAt: now }
          : { favoriteTotal: Math.max(0, (cat.favoriteTotal || 0) - removed), updatedAt: now };
        await db.collection(CATS).doc(catId).update({ data });
      } catch (e) {
        /* 单只猫计数回退失败不影响注销 */
      }
    }
  }

  let comments = 0;
  try {
    comments = await updateWhere(db, COMMENTS, { userId: user._id, deleted: false }, { deleted: true });
  } catch (e) {
    comments = 0;
  }

  let cats = 0;
  let pendingCatIds = [];
  // 注销时清理「未通过的提交」：pending + rejected（审计：以前只清 pending，
  // 被驳回的提交会留下来且 submittedBy 被置 null，成为不可达死数据）；
  // 取 id 也改分页取全量，避免 >100 条时关系残留。
  const statusCond = db.command && db.command.in ? db.command.in(['pending', 'rejected']) : 'pending';
  const submitCond = { submittedBy: user._id, status: statusCond };
  try {
    const rows = await fetchAll(db, CATS, submitCond);
    pendingCatIds = rows.map((cat) => cat && cat._id).filter(Boolean);
  } catch (e) {
    pendingCatIds = [];
  }
  try {
    const res = await db
      .collection(CATS)
      .where(submitCond)
      .update({ data: { deleted: true, updatedAt: now } });
    cats = (res && res.stats && res.stats.updated) || 0;
  } catch (e) {
    cats = 0;
  }
  for (const catId of pendingCatIds) {
    try {
      await removeRelationsForCat(db, catId);
    } catch (e) {
      /* 关系清理失败不影响注销 */
    }
  }
  // 撤回本人 pending/rejected 的「照片提交」（挂在别人已通过猫上的照片）：
  // 否则注销后审核中心出现无主待审照片，rejected 照片也永远没人能删（复查修复）。
  let photosRemoved = 0;
  try {
    const approvedCats = await fetchAll(db, CATS, { status: 'approved', deleted: false });
    for (const cat of approvedCats) {
      if (!cat || !cat._id) continue;
      let removedFiles = [];
      const out = await mutateCat(db, cat._id, (fresh) => {
        const photos = fresh.photos || [];
        const mine = photos.filter(
          (p) => p && p.uploaderId === user._id && p.status !== 'approved'
        );
        if (!mine.length) return null;
        const ids = new Set(mine.map((p) => p.photoId));
        const left = photos.filter((p) => !ids.has(p.photoId));
        removedFiles = mine.map((p) => p.fileId).filter(Boolean);
        return {
          data: { photos: left, coverPhotoId: nextCover(left, fresh.coverPhotoId || null) },
          result: { removed: mine.length },
        };
      });
      if (out.ok && out.changed) {
        photosRemoved += (out.result && out.result.removed) || 0;
        await deleteCloudFiles(db, cloud, removedFiles);
      }
    }
  } catch (e) {
    console.error('[api] deleteAccount pending photos cleanup failed', e);
  }

  try {
    await db.collection(CATS).where({ submittedBy: user._id }).update({ data: { submittedBy: null } });
  } catch (e) {
    /* 没有投稿时没有匹配，忽略 */
  }

  // R8：AI 会话/消息/缓存/用量都属于个人数据，注销必须一并硬删除。
  // 先写一个 3 分钟 TTL 的纯标记（不含业务内容），让注销瞬间仍在运行的 AI 流
  // 在 saveAssistant/append 前能看到并停止写入；失败时清掉标记。
  const tombstoneId = `tombstone:${user._id}`;
  let tombstoneSet = false;
  try {
    await db.collection('ai_usage').doc(tombstoneId).set({
      data: {
        userId: '__tombstone__',
        deletedUserId: user._id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        expiresAt: Date.now() + 3 * 60 * 1000,
      },
    });
    tombstoneSet = true;
  } catch (e) {
    // AI 未开通/集合不存在时不影响注销；已开通环境应正常写入
    console.error('[api] deleteAccount tombstone write failed', e);
  }

  try {
    // ai-* 集合在尚未开通 AI 的环境里可能不存在：removeWhere 失败按 0 处理，不阻塞注销。
    const aiCleaned = {};
    for (const name of AI_COLLECTIONS) {
      try {
        aiCleaned[name] = await removeWhere(db, name, { userId: user._id }, { maxLoops: 100 });
        const left = await fetchAll(db, name, { userId: user._id }, { maxPages: 20 });
        if (left.length) {
          console.error('[api] deleteAccount AI cleanup incomplete', name, left.length);
          throw new AppError('INTERNAL', 'err.INTERNAL', 500, `ai cleanup incomplete: ${name}`);
        }
      } catch (e) {
        if (isMissingCollectionError(e)) {
          aiCleaned[name] = 0;
          continue;
        }
        console.error('[api] deleteAccount AI cleanup failed', name, e);
        throw e;
      }
    }

    await db.collection(USERS).doc(user._id).remove();
    return {
      deleted: true,
      cleaned: { likes, comments, cats, favorites, photos: photosRemoved, ai: aiCleaned },
    };
  } catch (e) {
    if (tombstoneSet) {
      await db.collection('ai_usage').doc(tombstoneId).remove().catch(() => {});
    }
    throw e;
  }
}

module.exports = { setCredentials, changePassword, deleteAccount };
