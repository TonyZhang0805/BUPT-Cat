const test = require('node:test');
const assert = require('node:assert');
const { addComment } = require('../handlers/comments');

// 内存假 db：cats 单文档 get（评论前校验猫存在且已通过）+ comments add
function makeDb({ cats = [], comments = [] } = {}) {
  const state = {
    cats: cats.map((c) => ({ ...c })),
    comments: comments.map((c) => ({ ...c })),
  };
  let seq = 0;
  return {
    state,
    collection(name) {
      if (name === 'cats') {
        return {
          doc(id) {
            return {
              async get() {
                const cat = state.cats.filter((c) => c._id === id)[0];
                if (!cat) throw new Error('not found');
                return { data: cat };
              },
            };
          },
        };
      }
      if (name === 'comments') {
        return {
          async add({ data }) {
            seq += 1;
            const doc = { ...data, _id: `m-new-${seq}` };
            state.comments.push(doc);
            return { _id: doc._id };
          },
        };
      }
      throw new Error(`unexpected collection: ${name}`);
    },
  };
}

const user = { _id: 'u1', role: 'user', nickname: '小鱼干', mutedUntil: null };
const approvedCat = { _id: 'c1', name: '三花', status: 'approved', deleted: false };

test('addComment：给已通过且未删除的猫评论 → 落库并返回 comment', async () => {
  const db = makeDb({ cats: [approvedCat] });
  const out = await addComment({ db, user, payload: { catId: 'c1', content: '  好可爱  ' } });

  assert.equal(out.comment._id, 'm-new-1');
  assert.equal(out.comment.catId, 'c1');
  assert.equal(out.comment.content, '好可爱');
  assert.equal(out.comment.canDelete, true, '自己的评论应带可删标记');

  assert.equal(db.state.comments.length, 1);
  const saved = db.state.comments[0];
  assert.equal(saved.catId, 'c1');
  assert.equal(saved.userId, 'u1');
  assert.equal(saved.nickname, '小鱼干');
  assert.equal(saved.content, '好可爱');
  assert.equal(saved.deleted, false);
  assert.equal(typeof saved.createdAt, 'number');
  assert.ok(saved.createdAt > 0);
});

test('addComment：猫不存在 / 已软删 / status 非 approved → NOT_FOUND（新加的保护）', async () => {
  const cases = [
    { label: '不存在', db: makeDb(), catId: 'ghost' },
    { label: '已软删', db: makeDb({ cats: [{ _id: 'c-del', status: 'approved', deleted: true }] }), catId: 'c-del' },
    { label: '待审', db: makeDb({ cats: [{ _id: 'c-pending', status: 'pending', deleted: false }] }), catId: 'c-pending' },
    { label: '被驳回', db: makeDb({ cats: [{ _id: 'c-rejected', status: 'rejected', deleted: false }] }), catId: 'c-rejected' },
  ];
  for (const item of cases) {
    await assert.rejects(
      () => addComment({ db: item.db, user, payload: { catId: item.catId, content: '可爱' } }),
      (e) => e.code === 'NOT_FOUND' && e.msgKey === 'err.cat.notFound',
      `${item.label} 应 NOT_FOUND`
    );
    assert.equal(item.db.state.comments.length, 0, `${item.label} 不能落库`);
  }
});

test('addComment：被禁言用户 → MUTED，且不落库', async () => {
  const db = makeDb({ cats: [approvedCat] });
  const muted = { ...user, mutedUntil: Date.now() + 3600 * 1000 };
  await assert.rejects(
    () => addComment({ db, user: muted, payload: { catId: 'c1', content: '我还能说话吗' } }),
    (e) => e.code === 'MUTED' && e.msgKey === 'err.MUTED'
  );
  assert.equal(db.state.comments.length, 0);
});

test('addComment：空内容 / 超 200 字 / 非字符串 → VALIDATION，且不落库', async () => {
  const db = makeDb({ cats: [approvedCat] });
  for (const content of ['   ', 'a'.repeat(201), 123, undefined]) {
    await assert.rejects(
      () => addComment({ db, user, payload: { catId: 'c1', content } }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.comment.invalid'
    );
  }
  assert.equal(db.state.comments.length, 0);
});

test('addComment：catId 缺失 / 非字符串 → VALIDATION err.cat.notFound，且不落库', async () => {
  const db = makeDb({ cats: [approvedCat] });
  for (const catId of [undefined, null, 123]) {
    await assert.rejects(
      () => addComment({ db, user, payload: { catId, content: '可爱' } }),
      (e) => e.code === 'VALIDATION' && e.msgKey === 'err.cat.notFound'
    );
  }
  assert.equal(db.state.comments.length, 0);
});
