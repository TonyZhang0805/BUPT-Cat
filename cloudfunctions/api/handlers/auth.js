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
const { DEFAULT_CONFIG } = require('../lib/bootstrap');

const USERS = 'users';
const CONFIG = 'config';

async function findOne(db, collection, where) {
  const res = await db.collection(collection).where(where).limit(1).get();
  return (res && res.data && res.data[0]) || null;
}

async function readConfig(db) {
  try {
    const res = await db.collection(CONFIG).doc('app').get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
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
    const cfg = (await readConfig(db)) || DEFAULT_CONFIG;
    const role = cfg.ownerClaimed ? 'user' : 'owner';
    user = await createUser(db, newUserDoc({ openid: OPENID, role }));
    if (role === 'owner') {
      await db.collection(CONFIG).doc('app').update({
        data: { ownerClaimed: true, ownerOpenid: OPENID },
      });
      claimedOwner = true;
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
  if (!user || !user.passwordHash || hashPassword(password, user.salt) !== user.passwordHash) {
    throw new ApiError('VALIDATION', 'err.auth.wrongCredentials');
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
