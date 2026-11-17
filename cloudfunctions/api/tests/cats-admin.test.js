const test = require('node:test');
const assert = require('node:assert');
const { updateCat, submitCat, approve, deleteCat } = require('../handlers/cats-admin');

function fakeDb(cat, dupRows) {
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
        where(where) {
          return {
            limit() {
              return {
                async get() {
                  // 默认无同名猫；需要查重命中时用 fakeDb(cat, [dup])
                  const hits = (arguments.length, dupRows || []).filter((row) =>
                    Object.keys(where).every((k) => row[k] === where[k])
                  );
                  return { data: hits };
                },
              };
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

test('updateCat：普通用户改别人的已通过猫 → 同样写入 pendingEdit（设计 §2.2：可提修改）', async () => {
  const db = fakeDb(cat);
  const out = await updateCat({ db, user: { _id: 'u9', role: 'user' }, payload: { id: 'c1', fields: { name: '路人纠错' } } });
  assert.equal(out.pending, true);
  assert.equal(db.writes[0].data.pendingEdit.__set.fields.name, '路人纠错');
});

test('updateCat：普通用户改待审/被驳回的猫 → CONFLICT（不能绕过审核）', async () => {
  const pendingCat = { ...cat, status: 'pending', submittedBy: 'u1' };
  await assert.rejects(
    () => updateCat({ db: fakeDb(pendingCat), user: { _id: 'u1', role: 'user' }, payload: { id: 'c1', fields: { name: 'x' } } }),
    (e) => e.code === 'CONFLICT'
  );
});

test('updateCat：新提一次待审编辑会清掉上一次驳回理由', async () => {
  const db = fakeDb({ ...cat, rejectReason: '上次被驳回' });
  await updateCat({ db, user, payload: { id: 'c1', fields: { name: '再改一次' } } });
  assert.equal(db.writes[0].data.rejectReason, null);
});

test('submitCat：同校区同名 → CONFLICT', async () => {
  const dup = { name: '橘座', campus: 'xitucheng', status: 'approved', deleted: false };
  await assert.rejects(
    () => submitCat({ db: fakeDb(null, [dup]), user, payload: { name: '橘座', campus: 'xitucheng' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.cat.nameTaken'
  );
});

test('submitCat：管理员提交直接 approved', async () => {
  const db = fakeDb(null, []);
  await submitCat({ db, user: owner, payload: { name: '管理员新猫' } });
  assert.equal(db.added[0].status, 'approved');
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

test('submitCat：普通用户可填绝育/领养/喵星，但不能填 location（服务端剔除）', async () => {
  const db = fakeDb(null, []);
  await submitCat({
    db,
    user,
    payload: { name: '状态猫', isNeutered: true, isAdopted: true, isInCatStar: true, location: '3号楼后' },
  });
  const doc = db.added[0];
  assert.equal(doc.isNeutered, true);
  assert.equal(doc.isAdopted, true);
  assert.equal(doc.isInCatStar, true);
  assert.equal(doc.location, '');
  assert.equal(doc.status, 'pending');
});
