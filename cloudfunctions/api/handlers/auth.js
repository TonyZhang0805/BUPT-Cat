'use strict';

const { ApiError } = require('../lib/respond');
const {
  hashPassword,
  randomSalt,
  randomToken,
  validateUsername,
  validatePassword,
  projectUser,
  newUserDoc,
} = require('../lib/auth-util');
const { DEFAULT_CONFIG, readConfigStrict } = require('../lib/bootstrap');

const USERS = 'users';
const CONFIG = 'config';
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 5 * 60 * 1000;

async function findOne(db, collection, where) {
  const res = await db.collection(collection).where(where).limit(1).get();
  return (res && res.data && res.data[0]) || null;
}

// 读 config/app：文档不存在返回 null；其它读取异常向上抛（fail-closed）。
// 绝不能把瞬时错误当成「未认领」——那会让任意新微信用户变成 owner。
const readConfig = readConfigStrict;

// 首次部署/新环境：确保 config/app 存在并认领 owner。
// 返回 true 表示本次调用真的拿到了 owner 身份（写后回读校验，并发下只有一个赢家）。
async function claimOwner(db, openid) {
  const cfg = await readConfig(db);
  if (!cfg) {
    try {
      // add 是原子的：_id 冲突说明已被并发请求认领
      await db.collection(CONFIG).add({
        data: { _id: 'app', ...DEFAULT_CONFIG, ownerClaimed: true, ownerOpenid: openid },
      });
      return true;
    } catch (e) {
      const fresh = await readConfig(db);
      if (!fresh) throw e; // 不是「已被别人创建」，而是写失败：不能假装认领成功
      return false;
    }
  }
  if (cfg.ownerClaimed) return false;

  await db.collection(CONFIG).doc('app').update({
    data: { ownerClaimed: true, ownerOpenid: openid },
  });
  const fresh = await readConfig(db);
  return !!fresh && fresh.ownerOpenid === openid;
}

async function updateUser(db, userId, data) {
  await db.collection(USERS).doc(userId).update({ data });
}

async function issueTokenIfMissing(db, user) {
  if (user.sessionToken) return user.sessionToken;
  const token = randomToken();
  await updateUser(db, user._id, { sessionToken: token });
  return token;
}

async function createUser(db, doc) {
  const res = await db.collection(USERS).add({ data: doc });
  return { ...doc, _id: res._id };
}

// 微信登录：OPENID 优先；无用户时创建，首个用户成为 owner
async function login({ db, cloud }) {
  const { OPENID } = cloud.getWXContext ? cloud.getWXContext() : {};
  if (!OPENID) throw new ApiError('UNAUTHORIZED', 'err.auth.wechatUnavailable');

  let user = await findOne(db, USERS, { openid: OPENID });
  let claimedOwner = false;

  if (!user) {
    const cfg = await readConfig(db);
    const role = cfg && cfg.ownerClaimed ? 'user' : 'owner';
    user = await createUser(db, newUserDoc({ openid: OPENID, role }));
    if (role === 'owner') {
      try {
        const claimed = await claimOwner(db, OPENID);
        if (!claimed) {
          // 并发下被别人抢先认领：降级为普通用户，绝不能出现两个 owner
          user = { ...user, role: 'user' };
          await updateUser(db, user._id, { role: 'user' });
        }
        claimedOwner = claimed;
      } catch (e) {
        // 认领失败：把刚建出来的 owner 半成品回滚掉。
        // 否则用户文档已是 owner 而 config 仍未认领，重试登录会跳过认领直接拿到 owner。
        try {
          await db.collection(USERS).doc(user._id).remove();
        } catch (e2) {
          /* 回滚尽力而为，原始错误优先抛出 */
        }
        throw e;
      }
    }
  }

  const token = await issueTokenIfMissing(db, user);
  return { token, user: projectUser(user), claimedOwner };
}

async function register({ db, payload }) {
  const username = validateUsername(payload.username);
  if (!username) throw new ApiError('VALIDATION', 'err.auth.usernameInvalid');
  const password = validatePassword(payload.password);
  if (!password) throw new ApiError('VALIDATION', 'err.auth.passwordTooWeak');

  if (await findOne(db, USERS, { username })) {
    throw new ApiError('CONFLICT', 'err.auth.usernameTaken');
  }

  const salt = randomSalt();
  const nickname = typeof payload.nickname === 'string' ? payload.nickname.trim().slice(0, 20) : '';
  const doc = newUserDoc({
    username,
    salt,
    passwordHash: hashPassword(password, salt),
    role: 'user',
    nickname: nickname || null,
  });
  const user = await createUser(db, doc);
  return { token: user.sessionToken, user: projectUser(user) };
}

async function loginByPassword({ db, payload }) {
  const username = validateUsername(payload.username);
  const password = typeof payload.password === 'string' ? payload.password : '';
  if (!username || !password) throw new ApiError('VALIDATION', 'err.auth.wrongCredentials');

  const user = await findOne(db, USERS, { username });
  if (user && user.loginLockUntil && user.loginLockUntil > Date.now()) {
    throw new ApiError('RATE_LIMIT', 'err.auth.tooManyAttempts');
  }
  if (!user || !user.passwordHash || hashPassword(password, user.salt) !== user.passwordHash) {
    // 只锁已存在的账号；用户名不存在时不写库，避免被用来探测/刷写。
    if (user) {
      const fails = (user.loginFailCount || 0) + 1;
      const patch = { loginFailCount: fails };
      if (fails >= LOGIN_MAX_FAILS) patch.loginLockUntil = Date.now() + LOGIN_LOCK_MS;
      await updateUser(db, user._id, patch);
    }
    throw new ApiError('VALIDATION', 'err.auth.wrongCredentials');
  }
  if (user.loginFailCount || user.loginLockUntil) {
    await updateUser(db, user._id, { loginFailCount: 0, loginLockUntil: 0 });
  }

  const token = await issueTokenIfMissing(db, user);
  return { token, user: projectUser(user) };
}

// 账号密码用户绑定微信：一个 openid 只能对应一个账号，
// 且一个账号一旦绑定过微信就不再换绑（否则等于换了个身份登录）。
async function bindWechat({ db, user, cloud }) {
  const { OPENID } = cloud.getWXContext ? cloud.getWXContext() : {};
  if (!OPENID) throw new ApiError('UNAUTHORIZED', 'err.auth.wechatUnavailable');
  if (user.openid === OPENID) return { user: projectUser(user) };
  if (user.openid) throw new ApiError('CONFLICT', 'err.auth.wechatAlreadyBound');

  const existing = await findOne(db, USERS, { openid: OPENID });
  if (existing && existing._id !== user._id) {
    throw new ApiError('CONFLICT', 'err.auth.wechatBound');
  }

  await updateUser(db, user._id, { openid: OPENID });
  return { user: projectUser({ ...user, openid: OPENID }) };
}

async function setProfile({ db, user, payload }) {
  const data = {};
  if (typeof payload.nickname === 'string') {
    const nickname = payload.nickname.trim().slice(0, 20);
    if (!nickname) throw new ApiError('VALIDATION', 'err.user.nicknameInvalid');
    data.nickname = nickname;
    data.nicknameSet = true;
  }
  if (typeof payload.avatarUrl === 'string') {
    data.avatarUrl = payload.avatarUrl.slice(0, 500);
  }
  if (!Object.keys(data).length) throw new ApiError('VALIDATION', 'err.validation');

  await updateUser(db, user._id, data);
  return { user: projectUser({ ...user, ...data }) };
}

async function getMe({ user }) {
  return { user: projectUser(user) };
}

async function logout({ db, user }) {
  await updateUser(db, user._id, { sessionToken: null });
  return { loggedOut: true };
}

module.exports = { login, register, loginByPassword, bindWechat, setProfile, getMe, logout };
