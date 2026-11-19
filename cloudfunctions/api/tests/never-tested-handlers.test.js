const test = require('node:test');
const assert = require('node:assert');
const { register, loginByPassword, setProfile, getMe, logout } = require('../handlers/auth');
const { deleteCat, listMySubmissions } = require('../handlers/cats-admin');
const { hashPassword } = require('../lib/auth-util');

// 内存假 db：users + cats，支持 doc.get/update、where().limit().get()、
// where().orderBy().limit().get()、users.add()
function makeDb({ users = [], cats = [] } = {}) {
  const state = {
    users: users.map((u) => ({ ...u })),
    cats: cats.map((c) => ({ ...c })),
    writes: [],
  };
  let userSeq = 0;
  const match = (doc, where) => Object.keys(where).every((key) => doc[key] === where[key]);
  return {
    state,
    collection(name) {
      const rows = () => state[name] || (state[name] = []);
      const chain = (cond) => {
        const selected = () => rows().filter((doc) => match(doc, cond));
        const q = {
          orderBy() {
            return q;
          },
          limit() {
            return { get: async () => ({ data: selected().slice() }) };
          },
          get: async () => ({ data: selected().slice() }),
        };
        return q;
      };
      return {
        doc(id) {
          return {
            async get() {
              const found = rows().filter((x) => x._id === id)[0];
              if (!found) throw new Error('not found');
              return { data: found };
            },
            async update({ data }) {
              state.writes.push({ collection: name, id, data });
              const found = rows().filter((x) => x._id === id)[0];
              if (!found) return { stats: { updated: 0 } };
              Object.assign(found, data);
              return { stats: { updated: 1 } };
            },
          };
        },
        where(cond) {
          return chain(cond);
        },
        async add({ data }) {
          if (name !== 'users') throw new Error(`unexpected add: ${name}`);
          userSeq += 1;
          const doc = { ...data, _id: data._id || `u-new-${userSeq}` };
          rows().push(doc);
          return { _id: doc._id };
        },
      };
    },
  };
}

const SALT = 'salt-1';

function passwordUser(extra = {}) {
  return {
    _id: 'u-pwd',
    openid: null,
    username: 'tony_test01',
    passwordHash: hashPassword('secret123', SALT),
    salt: SALT,
    nickname: '铲屎官_B',
    nicknameSet: false,
    avatarUrl: '',
    role: 'user',
    sessionToken: 'tok-1',
    ...extra,
  };
}

// ---------- register ----------

test('register：用户名重复 → CONFLICT err.auth.usernameTaken，且不重复建号', async () => {
  const db = makeDb({ users: [passwordUser({ _id: 'u-existing', username: 'taken01' })] });
  await assert.rejects(
    () => register({ db, payload: { username: 'Taken01', password: 'secret123' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.auth.usernameTaken'
  );
  assert.equal(db.state.users.length, 1);
});

test('register：非法用户名 / 弱密码 → VALIDATION，且不落库', async () => {
  const db = makeDb();
  await assert.rejects(
    () => register({ db, payload: { username: 'ab', password: 'secret123' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.auth.usernameInvalid'
  );
  await assert.rejects(
    () => register({ db, payload: { username: 'ok_name', password: '123' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.auth.passwordTooWeak'
  );
  assert.equal(db.state.users.length, 0);
});

test('register：成功创建 role=user 账号并返回可用的 token', async () => {
  const db = makeDb();
  const out = await register({ db, payload: { username: 'LeLe_01', password: 'secret123', nickname: '  小乐  ' } });

  assert.equal(out.user.role, 'user');
  assert.equal(out.user.username, 'lele_01', '用户名统一小写');
  assert.equal(out.user.nickname, '小乐');
  assert.equal(out.user.hasPassword, true);
  assert.ok(out.token);
  for (const key of ['openid', 'passwordHash', 'salt', 'sessionToken']) {
    assert.equal(key in out.user, false, `返回体不能泄露 ${key}`);
  }

  assert.equal(db.state.users.length, 1);
  const saved = db.state.users[0];
  assert.equal(saved.username, 'lele_01');
  assert.equal(saved.role, 'user');
  assert.equal(saved.openid, null);
  assert.ok(saved.salt);
  assert.equal(saved.passwordHash, hashPassword('secret123', saved.salt));
  assert.equal(out.token, saved.sessionToken, '返回的 token 必须是落库的那个');
});

// ---------- loginByPassword ----------

test('loginByPassword：密码错误→记失败次数；用户名不存在→不写库', async () => {
  const db = makeDb({ users: [passwordUser()] });
  await assert.rejects(
    () => loginByPassword({ db, payload: { username: 'tony_test01', password: 'wrong-pass' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.auth.wrongCredentials'
  );
  await assert.rejects(
    () => loginByPassword({ db, payload: { username: 'nobody_01', password: 'secret123' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.auth.wrongCredentials'
  );
  assert.equal(db.state.writes.length, 1, '只应对已存在账号写入一次失败计数');
});

test('loginByPassword：连续 5 次失败后锁定 5 分钟', async () => {
  const db = makeDb({ users: [passwordUser({ sessionToken: null })] });
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(
      () => loginByPassword({ db, payload: { username: 'tony_test01', password: 'wrong-pass' } }),
      (e) => e.code === 'VALIDATION'
    );
  }
  await assert.rejects(
    () => loginByPassword({ db, payload: { username: 'tony_test01', password: 'secret123' } }),
    (e) => e.code === 'RATE_LIMIT' && e.msgKey === 'err.auth.tooManyAttempts'
  );
  const saved = db.state.users[0];
  assert.ok(saved.loginLockUntil > Date.now());
  assert.strictEqual(saved.loginFailCount, 5);
});

test('loginByPassword：密码正确 → 返回已有 token；没有 token 时生成并落库', async () => {
  const db = makeDb({ users: [passwordUser()] });
  const out = await loginByPassword({ db, payload: { username: 'tony_test01', password: 'secret123' } });
  assert.equal(out.token, 'tok-1', '已有 sessionToken 应复用');
  assert.equal(out.user._id, 'u-pwd');
  assert.equal(out.user.hasPassword, true);
  assert.equal('passwordHash' in out.user, false);
  assert.equal(db.state.writes.length, 0);

  const db2 = makeDb({ users: [passwordUser({ sessionToken: null })] });
  const out2 = await loginByPassword({ db: db2, payload: { username: 'tony_test01', password: 'secret123' } });
  assert.match(out2.token, /^[0-9a-f]{32}$/);
  assert.equal(db2.state.users[0].sessionToken, out2.token, '新 token 必须写库');
  assert.equal(db2.state.writes.length, 1);
});

// ---------- setProfile ----------

test('setProfile：空昵称 / 没传任何可改字段 → VALIDATION，且不写库', async () => {
  const db = makeDb({ users: [{ _id: 'u1', role: 'user', nickname: '旧名', sessionToken: 'tok' }] });
  const user = db.state.users[0];
  await assert.rejects(
    () => setProfile({ db, user, payload: { nickname: '   ' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.user.nicknameInvalid'
  );
  await assert.rejects(
    () => setProfile({ db, user, payload: {} }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.validation'
  );
  assert.equal(db.state.writes.length, 0);
});

test('setProfile：成功更新昵称与头像（昵称去空白并标记 nicknameSet）', async () => {
  const db = makeDb({ users: [{ _id: 'u1', role: 'user', nickname: '旧名', avatarUrl: '', nicknameSet: false }] });
  const user = db.state.users[0];
  const avatarUrl = 'cloud://env-1.bucket/avatars/u1.png';
  const out = await setProfile({ db, user, payload: { nickname: '  新名字  ', avatarUrl } });

  assert.equal(out.user.nickname, '新名字');
  assert.equal(out.user.nicknameSet, true);
  assert.equal(out.user.avatarUrl, avatarUrl);
  assert.deepEqual(db.state.writes[0].data, { nickname: '新名字', nicknameSet: true, avatarUrl });
  assert.equal(db.state.users[0].nickname, '新名字');
  assert.equal(db.state.users[0].avatarUrl, avatarUrl);

  // 过长的 avatarUrl 截断到 500（服务端兜底，避免脏数据）
  const db2 = makeDb({ users: [{ _id: 'u2', role: 'user', nickname: 'B' }] });
  const out2 = await setProfile({ db: db2, user: db2.state.users[0], payload: { avatarUrl: 'a'.repeat(600) } });
  assert.equal(out2.user.avatarUrl.length, 500);
  assert.equal(db2.state.users[0].avatarUrl.length, 500);
});

// ---------- getMe / logout ----------

test('getMe：返回投影，不带 openid / sessionToken / passwordHash / salt', async () => {
  const user = {
    _id: 'u1',
    openid: 'openid-a',
    sessionToken: 'tok-1',
    passwordHash: 'hash',
    salt: 'salt',
    nickname: '小鱼干',
    nicknameSet: true,
    avatarUrl: '',
    role: 'user',
    createdAt: 1,
  };
  const out = await getMe({ user });
  assert.equal(out.user._id, 'u1');
  assert.equal(out.user.role, 'user');
  assert.equal(out.user.nickname, '小鱼干');
  assert.equal(out.user.hasWechat, true);
  for (const key of ['openid', 'sessionToken', 'passwordHash', 'salt']) {
    assert.equal(key in out.user, false, `不能返回 ${key}`);
  }
});

test('logout：把 sessionToken 置 null', async () => {
  const db = makeDb({ users: [{ _id: 'u1', role: 'user', sessionToken: 'tok-1' }] });
  const out = await logout({ db, user: db.state.users[0] });

  assert.deepEqual(out, { loggedOut: true });
  assert.equal(db.state.users[0].sessionToken, null);
  assert.deepEqual(db.state.writes[0], { collection: 'users', id: 'u1', data: { sessionToken: null } });
});

// ---------- deleteCat ----------

test('deleteCat：管理员软删（deleted=true），不改 status', async () => {
  const db = makeDb({ cats: [{ _id: 'c1', name: '三花', status: 'approved', deleted: false }] });
  const out = await deleteCat({ db, user: { _id: 'a1', role: 'admin' }, payload: { id: 'c1' } });

  assert.deepEqual(out, { deleted: true });
  const saved = db.state.cats[0];
  assert.equal(saved.deleted, true);
  assert.equal(saved.status, 'approved', '软删不改审核状态');
  assert.equal(typeof saved.updatedAt, 'number');
  assert.ok(saved.updatedAt > 0);
  assert.equal(db.state.writes.length, 1);
});

test('deleteCat：普通用户 FORBIDDEN，且不写库', async () => {
  const db = makeDb({ cats: [{ _id: 'c1', name: '三花', status: 'approved', deleted: false }] });
  await assert.rejects(
    () => deleteCat({ db, user: { _id: 'u1', role: 'user' }, payload: { id: 'c1' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  assert.equal(db.state.writes.length, 0);
  assert.equal(db.state.cats[0].deleted, false);
});

test('deleteCat：已软删 / 不存在 → NOT_FOUND，且不写库', async () => {
  const db = makeDb({ cats: [{ _id: 'c-del', name: '三花', status: 'approved', deleted: true }] });
  const notFound = (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound';
  await assert.rejects(() => deleteCat({ db, user: { _id: 'o1', role: 'owner' }, payload: { id: 'c-del' } }), notFound);
  await assert.rejects(() => deleteCat({ db, user: { _id: 'o1', role: 'owner' }, payload: { id: 'ghost' } }), notFound);
  assert.equal(db.state.writes.length, 0);
});

// ---------- listMySubmissions ----------

test('listMySubmissions：只返回本人未删投稿，并带上自己的驳回理由（v2.12 无待审编辑摘要）', async () => {
  const db = makeDb({
    cats: [
      {
        _id: 'mine-approved',
        name: '我的已通过猫',
        status: 'approved',
        deleted: false,
        submittedBy: 'u1',
        createdAt: 300,
        location: '秘密地点',
        rejectReason: '上次编辑被驳回',
        pendingEdit: { fields: { name: '新名字' }, editBy: 'u1', editAt: 111 },
        photos: [],
      },
      {
        _id: 'mine-pending',
        name: '我的待审猫',
        status: 'pending',
        deleted: false,
        submittedBy: 'u1',
        createdAt: 200,
        rejectReason: '信息不全',
        pendingEdit: null,
        photos: [],
      },
      { _id: 'other-cat', name: '别人家的猫', status: 'approved', deleted: false, submittedBy: 'u2', createdAt: 250, photos: [] },
      { _id: 'mine-deleted', name: '我撤回的投稿', status: 'approved', deleted: true, submittedBy: 'u1', createdAt: 100, photos: [] },
    ],
  });

  const out = await listMySubmissions({ db, user: { _id: 'u1', role: 'user' } });
  const byId = {};
  out.cats.forEach((c) => {
    byId[c._id] = c;
  });
  assert.deepEqual(Object.keys(byId).sort(), ['mine-approved', 'mine-pending'], '只返回本人未删投稿');

  const approved = byId['mine-approved'];
  assert.equal(approved.rejectReason, '上次编辑被驳回');
  assert.equal('pendingEdit' in approved, false, '历史 pendingEdit 字段不再下发（v2.12 已移除待审编辑）');
  assert.equal('location' in approved, false, '普通用户看不到 location');
  assert.equal('canEdit' in approved, false, '投影不再下发 canEdit');

  const pending = byId['mine-pending'];
  assert.equal(pending.rejectReason, '信息不全');
  assert.equal('pendingEdit' in pending, false);
});

test('listMySubmissions：没有本人投稿时返回空数组', async () => {
  const db = makeDb({
    cats: [{ _id: 'other-cat', name: '别人的猫', status: 'approved', deleted: false, submittedBy: 'u2', photos: [] }],
  });
  const out = await listMySubmissions({ db, user: { _id: 'u1', role: 'user' } });
  assert.deepEqual(out.cats, []);
});
