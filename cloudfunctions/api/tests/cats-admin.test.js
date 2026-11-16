const test = require('node:test');
const assert = require('node:assert');
const { updateCat, submitCat, approve, deleteCat } = require('../handlers/cats-admin');

function fakeDb(cat) {
  const writes = [];
  const added = [];
  return {
    writes,
    added,
    command: { set: (value) => ({ __set: value }) },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (cat && id === cat._id) return { data: cat };
              throw new Error('not found');
            },
            async update({ data }) {
              writes.push({ id, data });
              return { stats: { updated: 1 } };
            },
          };
        },
        async add({ data }) {
          added.push(data);
          return { _id: 'new-id' };
        },
      };
    },
  };
}

const owner = { _id: 'o1', role: 'owner', nickname: 'owner' };
const user = { _id: 'u1', role: 'user', nickname: 'B' };
const cat = { _id: 'c1', name: '旧名', status: 'approved', deleted: false, submittedBy: 'u1', photos: [], likeTotal: 0 };

test('updateCat：普通用户改自己的猫 → 写入 pendingEdit', async () => {
  const db = fakeDb(cat);
  const out = await updateCat({ db, user, payload: { id: 'c1', fields: { name: '新名' } } });
  assert.equal(out.pending, true);
  assert.equal(db.writes.length, 1);
  // 必须用 db.command.set 整体替换（pendingEdit 原值为 null，直接写子文档会被 Mongo 拒绝）
  assert.deepEqual(db.writes[0].data.pendingEdit.__set.fields.name, '新名');
});

test('updateCat：管理员直接写入本体', async () => {
  const db = fakeDb(cat);
  const out = await updateCat({ db, user: owner, payload: { id: 'c1', fields: { name: '管理员改名' } } });
  assert.equal(out.applied, true);
  assert.equal(db.writes[0].data.name, '管理员改名');
});

test('updateCat：改别人的猫 → FORBIDDEN', async () => {
  await assert.rejects(
    () => updateCat({ db: fakeDb(cat), user: { _id: 'u9', role: 'user' }, payload: { id: 'c1', fields: { name: 'x' } } }),
    (e) => e.code === 'FORBIDDEN'
  );
});

test('submitCat：名字为空 → VALIDATION', async () => {
  await assert.rejects(
    () => submitCat({ db: fakeDb(null), user, payload: { name: '  ' } }),
    (e) => e.code === 'VALIDATION'
  );
});

test('submitCat：客户端塞 likeTotal/location 会被丢弃（普通用户）', async () => {
  const db = fakeDb(null);
  await submitCat({ db, user, payload: { name: '新猫', likeTotal: 999, location: 'x', status: 'approved' } });
  assert.equal(db.added[0].likeTotal, 0);
  assert.equal(db.added[0].location, '');
  assert.equal(db.added[0].status, 'pending');
});
