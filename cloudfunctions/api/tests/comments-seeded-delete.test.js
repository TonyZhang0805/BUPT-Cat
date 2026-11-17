const test = require('node:test');
const assert = require('node:assert');
const { canDeleteComment } = require('../lib/comments-util');
const { deleteComment } = require('../handlers/comments');

// canDeleteComment（owner 2026-11-17 收紧后的种子评论规则）：
// - admin 可删种子评论（seeded:true 且 authorRole=null，作者是虚构 userId，users 里查不到）
// - admin 不能删其他 admin / owner 的评论，也不能删「作者查不到但非种子」的评论
// - owner 仍可删任何评论

// 内存假 db：comments + users（够 deleteComment 用）
function makeDb({ comments = [], users = [] } = {}) {
  const state = {
    comments: comments.map((c) => ({ ...c })),
    users: users.map((u) => ({ ...u })),
    writes: [],
  };
  const rows = (name) => state[name] || [];
  return {
    state,
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              const found = rows(name).filter((x) => x._id === id)[0];
              if (!found) throw new Error('not found');
              return { data: found };
            },
            async update({ data }) {
              state.writes.push({ collection: name, id, data });
              const found = rows(name).filter((x) => x._id === id)[0];
              if (found) Object.assign(found, data);
              return { stats: { updated: 1 } };
            },
          };
        },
      };
    },
  };
}

const adminA = { _id: 'a1', role: 'admin' };
const adminB = { _id: 'a2', role: 'admin' };
const owner = { _id: 'o1', role: 'owner' };
const plain = { _id: 'u1', role: 'user' };

test('canDeleteComment：admin 可以删种子评论（seeded:true 且 authorRole=null）', () => {
  assert.equal(canDeleteComment(adminA, { _id: 'm1', userId: 'seed-user-1', seeded: true }, null), true);
});

test('canDeleteComment：admin 不能删「作者查不到但非种子」的评论（保守拒绝）', () => {
  assert.equal(canDeleteComment(adminA, { _id: 'm2', userId: 'ghost', seeded: false }, null), false);
  assert.equal(canDeleteComment(adminA, { _id: 'm2', userId: 'ghost' }, null), false);
});

test('canDeleteComment：admin 不能删其他管理员 / owner 的评论；owner 仍可删任何人的（含种子）', () => {
  assert.equal(canDeleteComment(adminA, { _id: 'm3', userId: 'a2' }, 'admin'), false);
  assert.equal(canDeleteComment(adminA, { _id: 'm4', userId: 'o1' }, 'owner'), false);
  assert.equal(canDeleteComment(owner, { _id: 'm3', userId: 'a2' }, 'admin'), true);
  assert.equal(canDeleteComment(owner, { _id: 'm4', userId: 'o1' }, 'owner'), true);
  assert.equal(canDeleteComment(owner, { _id: 'm1', userId: 'seed-user-1', seeded: true }, null), true);
});

test('canDeleteComment：普通用户不能删种子评论（只能删自己的）', () => {
  assert.equal(canDeleteComment(plain, { _id: 'm1', userId: 'seed-user-1', seeded: true }, null), false);
  assert.equal(canDeleteComment(plain, { _id: 'm1', userId: 'u1', seeded: true }, null), true);
});

test('deleteComment：管理员删种子评论成功（作者在 users 里查不到也不影响）', async () => {
  const db = makeDb({
    users: [adminA],
    comments: [
      { _id: 'seed-comment-1', catId: 'seed-cat-1', userId: 'seed-user-1', nickname: '小鱼干', content: '好可爱', deleted: false, seeded: true },
    ],
  });
  const out = await deleteComment({ db, user: adminA, payload: { id: 'seed-comment-1' } });
  assert.deepEqual(out, { deleted: true });
  assert.equal(db.state.comments[0].deleted, true);
  assert.equal(db.state.writes.length, 1);
  assert.deepEqual(db.state.writes[0].data, { deleted: true });
});

test('deleteComment：管理员删「作者查不到但非种子」的评论被拒，且不写库', async () => {
  const db = makeDb({
    users: [adminA],
    comments: [{ _id: 'm-x', catId: 'c1', userId: 'ghost', content: '来源不明', deleted: false }],
  });
  await assert.rejects(
    () => deleteComment({ db, user: adminA, payload: { id: 'm-x' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  assert.equal(db.state.comments[0].deleted, false);
  assert.equal(db.state.writes.length, 0);
});

test('deleteComment：管理员删其他管理员评论被拒；owner 可删', async () => {
  const comment = { _id: 'm-admin', catId: 'c1', userId: 'a2', content: '管理员评论', deleted: false };
  const db1 = makeDb({ users: [adminA, adminB], comments: [comment] });
  await assert.rejects(
    () => deleteComment({ db: db1, user: adminA, payload: { id: 'm-admin' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  assert.equal(db1.state.comments[0].deleted, false);

  const db2 = makeDb({ users: [owner, adminB], comments: [comment] });
  const out = await deleteComment({ db: db2, user: owner, payload: { id: 'm-admin' } });
  assert.deepEqual(out, { deleted: true });
  assert.equal(db2.state.comments[0].deleted, true);
});
