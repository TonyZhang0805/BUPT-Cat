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
const { removeWhere, fetchAll } = require('../lib/db-util');
const { removeRelationsForCat } = require('../lib/relations');

const USERS = 'users';
const COMMENTS = 'comments';
const CATS = 'cats';
const LIKES = 'cat_likes';
const FAVORITES = 'cat_favorites';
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
async function deleteAccount({ db, user }) {
  if (isOwner(user)) throw new ApiError('FORBIDDEN', 'err.account.ownerCannotDelete');

  const now = Date.now();

  let likeRows = [];
  try {
    const res = await db.collection(LIKES).where({ userId: user._id }).limit(MAX_LIMIT).get();
    likeRows = (res && res.data) || [];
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
  for (const catId of Object.keys(likedPerCat)) {
    const cat = await findById(db, CATS, catId);
    if (!cat) continue;
    const likeTotal = Math.max(0, (cat.likeTotal || 0) - likedPerCat[catId]);
    try {
      await db.collection(CATS).doc(catId).update({ data: { likeTotal, updatedAt: now } });
    } catch (e) {
      /* 单只猫计数回退失败不影响注销 */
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
  for (const catId of Object.keys(favoritePerCat)) {
    const cat = await findById(db, CATS, catId);
    if (!cat) continue;
    const favoriteTotal = Math.max(0, (cat.favoriteTotal || 0) - favoritePerCat[catId]);
    try {
      await db.collection(CATS).doc(catId).update({ data: { favoriteTotal, updatedAt: now } });
    } catch (e) {
      /* 单只猫计数回退失败不影响注销 */
    }
  }

  let comments = 0;
  try {
    const res = await db
      .collection(COMMENTS)
      .where({ userId: user._id, deleted: false })
      .update({ data: { deleted: true } });
    comments = (res && res.stats && res.stats.updated) || 0;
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
  try {
    await db.collection(CATS).where({ submittedBy: user._id }).update({ data: { submittedBy: null } });
  } catch (e) {
    /* 没有投稿时没有匹配，忽略 */
  }

  await db.collection(USERS).doc(user._id).remove();
  return { deleted: true, cleaned: { likes, comments, cats, favorites } };
}

module.exports = { setCredentials, changePassword, deleteAccount };
