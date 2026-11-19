const test = require('node:test');
const assert = require('node:assert');
const { setCredentials, changePassword, deleteAccount } = require('../handlers/account');
const { bindWechat } = require('../handlers/auth');
const { hashPassword } = require('../lib/auth-util');

// 内存版假 db：支持 doc().get/update/remove、where().limit().get()/update()/remove()
function makeDb(seed = {}) {
  const state = {
    users: (seed.users || []).map((x) => ({ ...x })),
    cats: (seed.cats || []).map((x) => ({ ...x })),
    comments: (seed.comments || []).map((x) => ({ ...x })),
    cat_likes: (seed.likes || []).map((x) => ({ ...x })),
    cat_favorites: (seed.cat_favorites || []).map((x) => ({ ...x })),
    cat_relations: (seed.cat_relations || []).map((x) => ({ ...x })),
  };
  const writes = [];

  function matches(doc, where) {
    return Object.keys(where).every((key) => {
      const want = where[key];
      if (want && typeof want === 'object' && want.__op === 'exists') return doc[key] !== undefined;
      return doc[key] === want;
    });
  }

  function collection(name) {
    if (!state[name]) state[name] = [];
    const rows = () => state[name];
    return {
      doc(id) {
        return {
          async get() {
            const found = rows().filter((x) => x._id === id)[0];
            if (!found) throw new Error('not found');
            return { data: found };
          },
          async update({ data }) {
            const found = rows().filter((x) => x._id === id)[0];
            if (!found) throw new Error('not found');
            writes.push({ collection: name, id, data });
            Object.assign(found, data);
            return { stats: { updated: 1 } };
          },
          async remove() {
            const index = rows().findIndex((x) => x._id === id);
            if (index < 0) throw new Error('not found');
            rows().splice(index, 1);
            return { stats: { removed: 1 } };
          },
        };
      },
      where(where) {
        const selected = () => rows().filter((doc) => matches(doc, where));
        return {
          limit() {
            return { get: async () => ({ data: selected().slice() }) };
          },
          get: async () => ({ data: selected().slice() }),
          async update({ data }) {
            const hit = selected();
            hit.forEach((doc) => {
              writes.push({ collection: name, id: doc._id, data });
              Object.assign(doc, data);
            });
            return { stats: { updated: hit.length } };
          },
          async remove() {
            const hit = selected();
            hit.forEach((doc) => {
              const index = rows().indexOf(doc);
              if (index >= 0) rows().splice(index, 1);
            });
            return { stats: { removed: hit.length } };
          },
        };
      },
      orderBy() {
        return { limit() { return { get: async () => ({ data: rows() }) }; } };
      },
    };
  }

  return { state, writes, collection };
}

function wechatUser(extra = {}) {
  return {
    _id: 'u-wechat',
    openid: 'openid-a',
    username: null,
    passwordHash: null,
    salt: null,
    nickname: '乐乐饲养员',
    role: 'user',
    sessionToken: 'token-a',
    ...extra,
  };
}

function passwordUser(extra = {}) {
  return {
    _id: 'u-pwd',
    openid: null,
    username: 'tony_test01',
    passwordHash: hashPassword('secret123', 'salt-1'),
    salt: 'salt-1',
    nickname: '铲屎官_B',
    role: 'user',
    sessionToken: 'token-b',
    ...extra,
  };
}

test('setCredentials：微信注册的账号首次设置用户名密码', async () => {
  const user = wechatUser();
  const db = makeDb({ users: [user] });
  const out = await setCredentials({ db, user, payload: { username: 'LeLe_01', password: 'secret123' } });
  assert.equal(out.user.username, 'lele_01', '用户名统一转小写');
  assert.equal(out.user.hasPassword, true);
  assert.equal(out.user.hasWechat, true);
  assert.equal(out.user.passwordHash, undefined, '返回体不泄露 passwordHash');
  assert.equal(out.user.salt, undefined);
  assert.equal(out.user.sessionToken, undefined);

  const saved = db.state.users[0];
  assert.equal(saved.username, 'lele_01');
  assert.ok(saved.salt);
  assert.equal(saved.passwordHash, hashPassword('secret123', saved.salt));
});

test('setCredentials：用户名全站唯一 + 已设置后不可改', async () => {
  const db = makeDb({ users: [wechatUser(), passwordUser()] });
  await assert.rejects(
    () => setCredentials({ db, user: db.state.users[0], payload: { username: 'tony_test01', password: 'secret123' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.auth.usernameTaken'
  );

  const already = passwordUser();
  await assert.rejects(
    () => setCredentials({ db: makeDb({ users: [already] }), user: already, payload: { username: 'other_name', password: 'secret123' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.account.usernameSet'
  );
});

test('setCredentials：用户名/密码不合法', async () => {
  const user = wechatUser();
  const db = makeDb({ users: [user] });
  await assert.rejects(
    () => setCredentials({ db, user, payload: { username: 'a', password: 'secret123' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.auth.usernameInvalid'
  );
  await assert.rejects(
    () => setCredentials({ db, user, payload: { username: 'ok_name', password: '123' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.auth.passwordTooWeak'
  );
});

test('changePassword：绑定微信的账号免原密码', async () => {
  const user = passwordUser({ openid: 'openid-a' });
  const db = makeDb({ users: [user] });
  const out = await changePassword({ db, user, payload: { password: 'newpass123' } });
  assert.equal(out.user.hasPassword, true);
  const saved = db.state.users[0];
  assert.equal(saved.passwordHash, hashPassword('newpass123', saved.salt));
  assert.notEqual(saved.passwordHash, user.passwordHash);
  assert.ok(saved.salt, '改密码要重新生成 salt');
});

test('changePassword：未绑定微信的账号必须验原密码', async () => {
  const user = passwordUser();
  const db = makeDb({ users: [user] });

  await assert.rejects(
    () => changePassword({ db, user, payload: { password: 'newpass123' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.account.oldPasswordWrong'
  );
  await assert.rejects(
    () => changePassword({ db, user, payload: { password: 'newpass123', oldPassword: 'wrong' } }),
    (e) => e.code === 'VALIDATION' && e.msgKey === 'err.account.oldPasswordWrong'
  );
  assert.equal(db.state.users[0].passwordHash, user.passwordHash, '验原密码失败不能改');

  await changePassword({ db, user, payload: { password: 'newpass123', oldPassword: 'secret123' } });
  const saved = db.state.users[0];
  assert.equal(saved.passwordHash, hashPassword('newpass123', saved.salt));
});

test('changePassword：还没密码的账号提示先设置', async () => {
  const user = wechatUser();
  await assert.rejects(
    () => changePassword({ db: makeDb({ users: [user] }), user, payload: { password: 'newpass123' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.account.noPassword'
  );
});

test('bindWechat：一个微信号只能绑一个账号、一个账号只能绑一次', async () => {
  const free = wechatUser({ _id: 'u-free', openid: null });
  const db = makeDb({ users: [free] });
  const cloud = { getWXContext: () => ({ OPENID: 'openid-new' }) };
  const out = await bindWechat({ db, cloud, user: free });
  assert.equal(out.user.hasWechat, true);
  assert.equal(db.state.users[0].openid, 'openid-new');

  // 已绑同一个微信 → 幂等
  const bound = db.state.users[0];
  const again = await bindWechat({ db, cloud, user: bound });
  assert.equal(again.user.hasWechat, true);

  // 已绑定过其他微信 → 不能换绑
  await assert.rejects(
    () => bindWechat({ db, cloud: { getWXContext: () => ({ OPENID: 'openid-other' }) }, user: bound }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.auth.wechatAlreadyBound'
  );

  // 该微信已属于别的账号 → 不能再被绑定
  const other = passwordUser({ _id: 'u-other', username: 'other_01' });
  const db2 = makeDb({ users: [wechatUser({ _id: 'u-owner' }), other] });
  await assert.rejects(
    () => bindWechat({ db: db2, cloud: { getWXContext: () => ({ OPENID: 'openid-a' }) }, user: db2.state.users[1] }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.auth.wechatBound'
  );
});

test('deleteAccount：总管理员禁止注销', async () => {
  const owner = wechatUser({ role: 'owner' });
  const db = makeDb({ users: [owner] });
  await assert.rejects(
    () => deleteAccount({ db, user: owner }),
    (e) => e.code === 'FORBIDDEN' && e.msgKey === 'err.account.ownerCannotDelete'
  );
  assert.equal(db.state.users.length, 1);
});

test('deleteAccount：删账号 + 清理点赞/评论/待审投稿，档案保留', async () => {
  const user = passwordUser();
  const db = makeDb({
    users: [user],
    cats: [
      { _id: 'c1', name: '三花', likeTotal: 5, favoriteTotal: 4, deleted: false, status: 'approved', submittedBy: 'someone' },
      { _id: 'c2', name: '西特乐', likeTotal: 3, favoriteTotal: 2, deleted: false, status: 'approved', submittedBy: 'u-pwd' },
      { _id: 'c3', name: '待审猫', likeTotal: 0, favoriteTotal: 0, deleted: false, status: 'pending', submittedBy: 'u-pwd' },
    ],
    comments: [
      { _id: 'm1', userId: 'u-pwd', content: '可爱', deleted: false },
      { _id: 'm2', userId: 'u-pwd', content: '喜欢', deleted: false },
      { _id: 'm3', userId: 'u-other', content: '路过', deleted: false },
    ],
    likes: [
      { _id: 'u-pwd_c1', userId: 'u-pwd', catId: 'c1', count: 2 },
      { _id: 'u-pwd_c2', userId: 'u-pwd', catId: 'c2', count: 1 },
      { _id: 'u-other_c1', userId: 'u-other', catId: 'c1', count: 1 },
    ],
    cat_favorites: [
      { _id: 'u-pwd_c1', userId: 'u-pwd', catId: 'c1', createdAt: 1 },
      { _id: 'u-pwd_c2', userId: 'u-pwd', catId: 'c2', createdAt: 2 },
      { _id: 'u-other_c1', userId: 'u-other', catId: 'c1', createdAt: 3 },
    ],
    cat_relations: [{ _id: 'c1_c3', aId: 'c1', bId: 'c3', type: 'friend' }],
  });

  const out = await deleteAccount({ db, user });
  assert.equal(out.deleted, true);
  assert.deepEqual(out.cleaned, {
    likes: 2,
    comments: 2,
    cats: 1,
    favorites: 2,
    photos: 0,
    ai: { ai_messages: 0, ai_sessions: 0, ai_cache: 0, ai_usage: 0 },
  });

  assert.equal(db.state.users.length, 0, '用户文档已删除');
  assert.equal(db.state.cat_likes.length, 1, '只删自己的点赞');
  assert.equal(db.state.cat_likes[0].userId, 'u-other');

  const byId = (id) => db.state.cats.filter((c) => c._id === id)[0];
  assert.equal(byId('c1').likeTotal, 3, 'likeTotal 扣掉自己的 2 个赞');
  assert.equal(byId('c2').likeTotal, 2, 'likeTotal 扣掉自己的 1 个赞');
  assert.equal(byId('c2').submittedBy, null, '已通过的档案保留但解除作者关联');
  assert.equal(byId('c2').deleted, false);
  assert.equal(byId('c3').deleted, true, '待审投稿撤回');
  assert.equal(byId('c1').favoriteTotal, 3, 'favoriteTotal 扣掉自己的 1 个收藏');
  assert.equal(byId('c2').favoriteTotal, 1, 'favoriteTotal 扣掉自己的 1 个收藏');
  assert.equal(db.state.cat_favorites.length, 1, '只删自己的收藏');
  assert.equal(db.state.cat_favorites[0].userId, 'u-other');
  assert.equal(db.state.cat_relations.length, 0, '待审投稿撤回时清理关系');

  const comments = db.state.comments;
  assert.equal(comments.filter((c) => c.userId === 'u-pwd').every((c) => c.deleted), true);
  assert.equal(comments.filter((c) => c.userId === 'u-other')[0].deleted, false);
});
