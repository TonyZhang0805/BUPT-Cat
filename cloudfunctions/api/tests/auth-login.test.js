const test = require('node:test');
const assert = require('node:assert');
const { login } = require('../handlers/auth');

// 内存版云数据库：users / config 两个集合。
// - config 文档不存在时按真实 SDK 的文案抛 "document not exist"（auth.js 用 isMissingDocError 识别）
// - configReadError 用于模拟「config 读取抛非文档不存在异常」的瞬时故障
// - config.add 第二次调用抛 duplicate key，用于模拟并发认领时的 _id 冲突
function makeDb({ users = [], config = null, configReadError = null, configUpdateError = null } = {}) {
  const state = {
    users: users.map((u) => ({ ...u })),
    config: config ? { ...config } : null,
    configAdds: 0,
    writes: [],
  };
  let userSeq = 0;

  const findUser = (id) => state.users.filter((u) => u._id === id)[0];

  function collection(name) {
    return {
      doc(id) {
        return {
          async get() {
            if (name === 'config') {
              if (configReadError) throw configReadError;
              if (!state.config) throw new Error('document not exist');
              return { data: { ...state.config } };
            }
            if (name === 'users') {
              const found = findUser(id);
              if (!found) throw new Error('not found');
              return { data: { ...found } };
            }
            throw new Error(`unexpected collection: ${name}`);
          },
          async update({ data }) {
            state.writes.push({ name, id, data });
            if (name === 'config') {
              if (configUpdateError) throw configUpdateError;
              if (state.config) Object.assign(state.config, data);
            }
            if (name === 'users') {
              const found = findUser(id);
              if (found) Object.assign(found, data);
            }
            return { stats: { updated: 1 } };
          },
          async remove() {
            if (name !== 'users') throw new Error(`unexpected remove: ${name}`);
            state.users = state.users.filter((u) => u._id !== id);
            return { stats: { removed: 1 } };
          },
        };
      },
      where(where) {
        return {
          limit() {
            return {
              async get() {
                const hits = state.users.filter((u) =>
                  Object.keys(where).every((key) => u[key] === where[key])
                );
                return { data: hits };
              },
            };
          },
        };
      },
      async add({ data }) {
        if (name === 'config') {
          state.configAdds += 1;
          if (state.config) throw new Error('duplicate key');
          state.config = { ...data };
          return { _id: data._id || 'app' };
        }
        if (name !== 'users') throw new Error(`unexpected add: ${name}`);
        userSeq += 1;
        const doc = { ...data, _id: data._id || `u-new-${userSeq}` };
        state.users.push(doc);
        return { _id: doc._id };
      },
    };
  }

  return { state, collection };
}

const cloudWith = (OPENID) => ({ getWXContext: () => ({ OPENID }) });

test('login：config 已认领 → 新微信用户 role=user、claimedOwner=false，且不改 config', async () => {
  const db = makeDb({ config: { _id: 'app', ownerClaimed: true, ownerOpenid: 'openid-owner' } });
  const out = await login({ db, cloud: cloudWith('openid-stranger') });

  assert.equal(out.user.role, 'user');
  assert.equal(out.claimedOwner, false);
  assert.equal(out.user.hasWechat, true);
  assert.ok(out.token, '应签发 token');
  assert.equal('openid' in out.user, false, '返回体不泄露 openid');
  assert.equal('sessionToken' in out.user, false, '返回体不泄露 token');

  const saved = db.state.users[0];
  assert.equal(saved.openid, 'openid-stranger');
  assert.equal(saved.role, 'user');
  assert.equal(out.token, saved.sessionToken);
  assert.equal(db.state.writes.filter((w) => w.name === 'config').length, 0, '不能改写已认领的 config');
  assert.equal(db.state.config.ownerOpenid, 'openid-owner');
});

test('login：config 文档不存在 → 首个登录者 role=owner，并创建 config/app', async () => {
  const db = makeDb();
  const out = await login({ db, cloud: cloudWith('openid-first') });

  assert.equal(out.user.role, 'owner');
  assert.equal(out.claimedOwner, true);
  assert.equal(db.state.users.length, 1);
  assert.equal(db.state.users[0].role, 'owner');
  assert.equal(db.state.users[0].openid, 'openid-first');

  assert.equal(db.state.configAdds, 1, '应创建且只创建一次 config 文档');
  assert.deepEqual(
    {
      _id: db.state.config._id,
      ownerClaimed: db.state.config.ownerClaimed,
      ownerOpenid: db.state.config.ownerOpenid,
      photoReviewRequired: db.state.config.photoReviewRequired,
      aiEnabled: db.state.config.aiEnabled,
    },
    {
      _id: 'app',
      ownerClaimed: true,
      ownerOpenid: 'openid-first',
      photoReviewRequired: false,
      aiEnabled: false,
    }
  );
});

test('login：config 存在但 ownerClaimed=false → 认领成功，库内 ownerOpenid 回读正确', async () => {
  const db = makeDb({ config: { _id: 'app', ownerClaimed: false, ownerOpenid: null } });
  const out = await login({ db, cloud: cloudWith('openid-claimer') });

  assert.equal(out.user.role, 'owner');
  assert.equal(out.claimedOwner, true);
  assert.equal(db.state.users[0].role, 'owner');
  assert.equal(db.state.config.ownerClaimed, true);
  assert.equal(db.state.config.ownerOpenid, 'openid-claimer');

  const configWrites = db.state.writes.filter((w) => w.name === 'config');
  assert.equal(configWrites.length, 1);
  assert.deepEqual(configWrites[0].data, { ownerClaimed: true, ownerOpenid: 'openid-claimer' });
});

test('login：config 读取抛非「文档不存在」异常 → reject（fail-closed），不建用户、不认领', async () => {
  const readError = new Error('database error');
  const db = makeDb({ configReadError: readError });

  await assert.rejects(
    () => login({ db, cloud: cloudWith('openid-stranger') }),
    (e) => e === readError || (e && e.message === 'database error')
  );

  // 修复前的严重漏洞：读失败被当成「未认领」，任何陌生人都能变成 owner。
  assert.equal(db.state.users.length, 0, '读失败时绝不能创建用户');
  assert.equal(db.state.configAdds, 0, '读失败时绝不能认领 owner');
  assert.equal(db.state.writes.length, 0);
});

test('login：config 缺失时两个微信并发首登 → 只有一个 owner，另一个降级为 user', async () => {
  const db = makeDb();
  const [a, b] = await Promise.all([
    login({ db, cloud: cloudWith('openid-a') }),
    login({ db, cloud: cloudWith('openid-b') }),
  ]);

  assert.equal([a, b].filter((r) => r.claimedOwner).length, 1, '只能有一个 claimedOwner=true');
  assert.equal([a, b].filter((r) => r.user.role === 'owner').length, 1, '返回体只能有一个 owner');
  assert.equal([a, b].filter((r) => r.user.role === 'user').length, 1);
  assert.equal(db.state.users.length, 2);
  assert.equal(db.state.users.filter((u) => u.role === 'owner').length, 1, '库里只能有一个 owner');
  assert.equal(db.state.users.filter((u) => u.role === 'user').length, 1);
  assert.equal(db.state.config.ownerClaimed, true);
  assert.equal(db.state.config.ownerOpenid === 'openid-a' || db.state.config.ownerOpenid === 'openid-b', true);
  // 被降级者的 role 要写回库（不能只在返回体里降级）
  const ownerOpenid = db.state.config.ownerOpenid;
  const ownerUser = db.state.users.filter((u) => u.role === 'owner')[0];
  assert.equal(ownerUser.openid, ownerOpenid);
});

test('login：认领 owner 写失败 → 回滚刚建的用户，避免「owner 半成品 + 环境未认领」', async () => {
  const updateError = new Error('write failed');
  const db = makeDb({
    config: { _id: 'app', ownerClaimed: false, ownerOpenid: null },
    configUpdateError: updateError,
  });

  await assert.rejects(
    () => login({ db, cloud: cloudWith('openid-unlucky') }),
    (e) => e === updateError || (e && e.message === 'write failed')
  );

  // 修复前的二次登录漏洞：用户文档留着 role=owner、config 仍未认领，
  // 下次登录会跳过认领直接拿到 owner 权限。
  assert.equal(db.state.users.length, 0, '认领失败必须回滚刚创建的用户');
  assert.equal(db.state.config.ownerClaimed, false);
});
