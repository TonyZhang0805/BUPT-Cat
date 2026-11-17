const test = require('node:test');
const assert = require('node:assert');
const { setRole, transferOwner, updateConfig, updateContact, listUsers } = require('../handlers/admin');

function fakeDb({ users = [], config = { ownerClaimed: true, ownerOpenid: 'o-owner' } } = {}) {
  const writes = [];
  return {
    writes,
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'config' && id === 'app') return { data: { _id: 'app', ...config } };
              const u = users.filter((x) => x._id === id)[0];
              if (!u) throw new Error('not found');
              return { data: u };
            },
            async update({ data }) {
              writes.push({ collection: name, id, data });
              if (name === 'config') Object.assign(config, data);
              return { stats: { updated: 1 } };
            },
          };
        },
        orderBy() {
          return {
            limit() {
              return { get: async () => ({ data: users }) };
            },
          };
        },
      };
    },
  };
}

const owner = { _id: 'o1', role: 'owner', nickname: 'O' };
const admin = { _id: 'a1', role: 'admin', nickname: 'A' };
const plain = { _id: 'u1', role: 'user', nickname: 'U' };
const other = { _id: 'u2', role: 'user', nickname: 'B', openid: 'o-b' };

test('listUsers：普通用户 FORBIDDEN；admin 可看且不泄露 openid/sessionToken', async () => {
  await assert.rejects(
    () => listUsers({ db: fakeDb({ users: [owner, other] }), user: plain }),
    (e) => e.code === 'FORBIDDEN'
  );
  const out = await listUsers({ db: fakeDb({ users: [owner, other] }), user: admin });
  assert.equal(out.users.length, 2);
  assert.equal('openid' in out.users[1], false, '不直接暴露 openid 字段');
  assert.equal('sessionToken' in out.users[0], false);
  // 绑定微信的用户额外下发 wechatId（= 绑定的微信 openid，仅管理员接口），未绑定为空
  assert.equal(out.users[1].wechatId, 'o-b');
  assert.equal(out.users[0].wechatId, '');
  assert.equal(out.config.ownerClaimed, true);
});

test('setRole：仅 owner；不能改 owner 角色；admin/user 互转', async () => {
  await assert.rejects(
    () => setRole({ db: fakeDb({ users: [other] }), user: admin, payload: { userId: 'u2', role: 'admin' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  const db = fakeDb({ users: [other] });
  const out = await setRole({ db, user: owner, payload: { userId: 'u2', role: 'admin' } });
  assert.equal(out.user.role, 'admin');
  assert.deepEqual(db.writes[0].data, { role: 'admin' });

  await assert.rejects(
    () => setRole({ db: fakeDb({ users: [owner] }), user: owner, payload: { userId: 'o1', role: 'admin' } }),
    (e) => e.code === 'FORBIDDEN'
  );
});

test('transferOwner：仅 owner；目标成为 owner、本人降为 admin、config.ownerOpenid 同步', async () => {
  const db = fakeDb({ users: [owner, other] });
  const out = await transferOwner({ db, user: owner, payload: { userId: 'u2' } });
  assert.equal(out.transferredTo, 'u2');
  const roles = db.writes.filter((w) => w.collection === 'users').map((w) => w.data.role);
  assert.deepEqual(roles.sort(), ['admin', 'owner']);
  const cfg = db.writes.filter((w) => w.collection === 'config')[0];
  assert.deepEqual(cfg.data, { ownerClaimed: true, ownerOpenid: 'o-b' });
});

test('updateConfig：仅 owner，写开关', async () => {
  await assert.rejects(
    () => updateConfig({ db: fakeDb(), user: admin, payload: { aiEnabled: true } }),
    (e) => e.code === 'FORBIDDEN'
  );
  const db = fakeDb();
  const out = await updateConfig({ db, user: owner, payload: { aiEnabled: true, photoReviewRequired: false } });
  assert.equal(out.config.aiEnabled, true);
  assert.deepEqual(db.writes[0].data, { aiEnabled: true, photoReviewRequired: false });
});

test('updateContact：本人可改，字段清洗', async () => {
  const db = fakeDb({ users: [plain] });
  const out = await updateContact({ db, user: plain, payload: { contact: { wechatOn: 1, wechat: ' wx_id ' } } });
  assert.equal(out.contact.wechatOn, true);
  assert.equal(out.contact.wechat, ' wx_id ');
  assert.equal(out.contact.phone, '');
});
