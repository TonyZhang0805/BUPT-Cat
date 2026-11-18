const test = require('node:test');
const assert = require('node:assert');
const { listComments, deleteComment } = require('../handlers/comments');

// 内存假 db：comments + users 两个集合，够 listComments / deleteComment 用
function makeDb({ comments = [], users = [], cats = [] } = {}) {
  const state = {
    comments: comments.map((c) => ({ ...c })),
    users: users.map((u) => ({ ...u })),
    cats: cats.map((c) => ({ ...c })),
    writes: [],
  };
  function matches(doc, where) {
    return Object.keys(where).every((key) => {
      const want = where[key];
      if (want && typeof want === 'object' && Array.isArray(want.$in)) return want.$in.indexOf(doc[key]) >= 0;
      return doc[key] === want;
    });
  }
  return {
    state,
    command: { in: (ids) => ({ $in: ids }) },
    collection(name) {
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
              state.writes.push({ collection: name, id, data });
              const found = rows().filter((x) => x._id === id)[0];
              if (found) Object.assign(found, data);
              return { stats: { updated: 1 } };
            },
          };
        },
        where(where) {
          const selected = () => rows().filter((doc) => matches(doc, where));
          const chain = {
            orderBy() {
              return chain;
            },
            limit() {
              return { get: async () => ({ data: selected() }) };
            },
            get: async () => ({ data: selected() }),
          };
          return chain;
        },
      };
    },
  };
}

const owner = { _id: 'o1', role: 'owner', nickname: '创建者' };
const adminA = { _id: 'a1', role: 'admin', nickname: '管理员A' };
const adminB = { _id: 'a2', role: 'admin', nickname: '管理员B' };
const userA = { _id: 'u1', role: 'user', nickname: '普通用户' };

function comment(id, userId, nickname) {
  return { _id: id, catId: 'c1', userId, nickname, content: '可爱', deleted: false, createdAt: 1 };
}

function seed() {
  return makeDb({
    users: [owner, adminA, adminB, userA],
    cats: [{ _id: 'c1', name: '测试猫', status: 'approved', deleted: false }],
    comments: [
      comment('m1', 'u1', '普通用户'),
      comment('m2', 'a2', '管理员B'),
      comment('m3', 'o1', '创建者'),
    ],
  });
}

test('listComments：普通管理员只能删自己的和普通用户的评论（他人管理员/总管理员的不给删除入口）', async () => {
  const db = seed();
  const out = await listComments({ db, user: adminA, payload: { catId: 'c1' } });
  const byId = {};
  out.comments.forEach((c) => {
    byId[c._id] = c;
  });
  assert.equal(byId.m1.canDelete, true, '普通用户的评论可删');
  assert.equal(byId.m2.canDelete, undefined, '其他管理员的评论不显示删除');
  assert.equal(byId.m3.canDelete, undefined, '总管理员的评论不显示删除');
});

test('listComments：总管理员可以删任何人的评论', async () => {
  const db = seed();
  const out = await listComments({ db, user: owner, payload: { catId: 'c1' } });
  assert.equal(out.comments.every((c) => c.canDelete === true), true);
});

test('listComments：普通用户只有自己的评论可删', async () => {
  const db = seed();
  const out = await listComments({ db, user: userA, payload: { catId: 'c1' } });
  const byId = {};
  out.comments.forEach((c) => {
    byId[c._id] = c;
  });
  assert.equal(byId.m1.canDelete, true);
  assert.equal(byId.m2.canDelete, undefined);
  assert.equal(byId.m3.canDelete, undefined);
});

test('deleteComment：普通管理员删普通用户评论成功；删其他管理员 / 总管理员评论被拒且不写库', async () => {
  const db = seed();
  const ok = await deleteComment({ db, user: adminA, payload: { id: 'm1' } });
  assert.equal(ok.deleted, true);

  await assert.rejects(
    () => deleteComment({ db, user: adminA, payload: { id: 'm2' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => deleteComment({ db, user: adminA, payload: { id: 'm3' } }),
    (e) => e.code === 'FORBIDDEN'
  );
  // 只有 m1 被写成 deleted（m2/m3 未被写）
  assert.equal(db.state.writes.length, 1);
  assert.equal(db.state.writes[0].id, 'm1');
  assert.equal(db.state.comments.filter((c) => c._id === 'm2')[0].deleted, false);
  assert.equal(db.state.comments.filter((c) => c._id === 'm3')[0].deleted, false);
});

test('deleteComment：总管理员可删管理员评论；普通用户删他人被拒', async () => {
  const db = seed();
  const out = await deleteComment({ db, user: owner, payload: { id: 'm2' } });
  assert.equal(out.deleted, true);

  await assert.rejects(
    () => deleteComment({ db, user: userA, payload: { id: 'm3' } }),
    (e) => e.code === 'FORBIDDEN'
  );
});
