const test = require('node:test');
const assert = require('node:assert');
const { reject } = require('../handlers/cats-admin');

// 极薄假 db：cats 单文档 get/update（reject 只用到这两个）
function makeDb(cats) {
  const state = { cats: cats.map((c) => ({ ...c })), writes: [] };
  return {
    state,
    collection() {
      return {
        doc(id) {
          return {
            async get() {
              const cat = state.cats.filter((c) => c._id === id)[0];
              if (!cat) throw new Error('not found');
              return { data: cat };
            },
            async update({ data }) {
              state.writes.push({ id, data });
              const cat = state.cats.filter((c) => c._id === id)[0];
              if (cat) Object.assign(cat, data);
              return { stats: { updated: 1 } };
            },
          };
        },
      };
    },
  };
}

const admin = { _id: 'a1', role: 'admin' };
const owner = { _id: 'o1', role: 'owner' };
const plain = { _id: 'u1', role: 'user' };
const catOf = (db, id) => db.state.cats.filter((c) => c._id === id)[0];

test('reject：驳回新提交（status=pending）→ 写 status=rejected + rejectReason', async () => {
  const db = makeDb([{ _id: 'c1', name: '待审猫', status: 'pending', deleted: false, rejectReason: null }]);
  const out = await reject({ db, user: admin, payload: { id: 'c1', reason: '  照片不清晰  ' } });

  assert.deepEqual(out, { rejected: true, editRejected: false });
  const saved = catOf(db, 'c1');
  assert.equal(saved.status, 'rejected');
  assert.equal(saved.rejectReason, '照片不清晰', '理由应去首尾空白后落库');
  assert.equal(typeof saved.updatedAt, 'number');
  assert.ok(saved.updatedAt > 0);
  assert.equal(db.state.writes.length, 1);
  assert.equal(db.state.writes[0].data.status, 'rejected');
});

test('reject：驳回待审编辑（approved + pendingEdit）→ 清空 pendingEdit 且保留管理员理由', async () => {
  const db = makeDb([
    {
      _id: 'c1',
      name: '已通过猫',
      status: 'approved',
      deleted: false,
      rejectReason: null,
      pendingEdit: { fields: { name: '改坏的名字' }, editBy: 'u1', editAt: 1 },
    },
  ]);
  const out = await reject({ db, user: owner, payload: { id: 'c1', reason: '改名不合适' } });

  assert.deepEqual(out, { rejected: true, editRejected: true });
  const saved = catOf(db, 'c1');
  assert.equal(saved.pendingEdit, null, '待审编辑必须清空');
  assert.equal(saved.rejectReason, '改名不合适', '驳回理由不能被丢掉（旧实现会丢）');
  assert.equal(saved.status, 'approved', '档案本体保持 approved，只是编辑被驳回');
  assert.equal(db.state.writes.length, 1);
  assert.deepEqual(
    { pendingEdit: db.state.writes[0].data.pendingEdit, rejectReason: db.state.writes[0].data.rejectReason },
    { pendingEdit: null, rejectReason: '改名不合适' }
  );
});

test('reject：理由为空 → VALIDATION err.audit.reasonRequired，且不写库', async () => {
  const db = makeDb([{ _id: 'c1', status: 'pending', deleted: false }]);
  for (const payload of [{ id: 'c1' }, { id: 'c1', reason: '   ' }, { id: 'c1', reason: 123 }]) {
    await assert.rejects(
      () => reject({ db, user: admin, payload }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.audit.reasonRequired'
    );
  }
  assert.equal(db.state.writes.length, 0);
  assert.equal(catOf(db, 'c1').status, 'pending');
});

test('reject：没有待办（approved 且无 pendingEdit）→ CONFLICT err.audit.nothingPending', async () => {
  const db = makeDb([{ _id: 'c1', status: 'approved', deleted: false, pendingEdit: null }]);
  await assert.rejects(
    () => reject({ db, user: admin, payload: { id: 'c1', reason: '理由' } }),
    (e) => e.code === 'CONFLICT' && e.msgKey === 'err.audit.nothingPending'
  );
  assert.equal(db.state.writes.length, 0);
});

test('reject：普通用户 → FORBIDDEN，且不写库', async () => {
  const db = makeDb([{ _id: 'c1', status: 'pending', deleted: false }]);
  await assert.rejects(
    () => reject({ db, user: plain, payload: { id: 'c1', reason: '我可以驳回吗' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  assert.equal(db.state.writes.length, 0);
  assert.equal(catOf(db, 'c1').status, 'pending');
});

test('reject：猫不存在或已软删 → NOT_FOUND，且不写库', async () => {
  const db = makeDb([{ _id: 'c-deleted', status: 'pending', deleted: true }]);
  const notFound = (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound';
  await assert.rejects(() => reject({ db, user: admin, payload: { id: 'nope', reason: '理由' } }), notFound);
  await assert.rejects(() => reject({ db, user: admin, payload: { id: 'c-deleted', reason: '理由' } }), notFound);
  assert.equal(db.state.writes.length, 0);
});
