'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('../../api/tests/fake-db');
const { normalizeConfig } = require('../config');
const store = require('../store');
const { compressSession, estimateTokens } = require('../compress');

const config = normalizeConfig({
  providers: [
    {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'test-key',
    },
  ],
  limits: { userPerMinute: 2, userPerDay: 3, globalPerDay: 5, dailyBudgetCny: 1 },
  agent: { keepRecentMessages: 2 },
});

function seedMessages(db, sessionId, userId, count) {
  let seq = 0;
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    seq += 1;
    rows.push({
      _id: `m${i}`,
      sessionId,
      userId,
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `message-${i}`,
      status: 'ok',
      refs: [],
      sources: [],
      archived: false,
      seq,
      createdAt: 1000 + i,
    });
  }
  return rows;
}

test('会话创建/列表/越权隔离/删除', async () => {
  const db = createFakeDb({});
  const s1 = await store.createSession(db, 'u1', '新对话');
  await store.createSession(db, 'u1', '第二');
  const list = await store.listSessions(db, 'u1');
  assert.strictEqual(list.length, 2);
  assert.strictEqual((await store.getSession(db, 'u1', s1._id))._id, s1._id);
  await assert.rejects(() => store.getSession(db, 'u2', s1._id), (e) => e.code === 'NOT_FOUND');

  await store.appendMessage(db, store.messageDoc({ sessionId: s1._id, userId: 'u1', role: 'user', content: 'hi', seq: 1 }));
  await store.deleteSession(db, 'u1', s1._id);
  assert.strictEqual(db.all('ai_sessions').length, 1);
  assert.strictEqual(db.all('ai_messages').length, 0);
});

test('压缩：旧消息 archived、摘要落库、版本 +1；CAS 冲突', async () => {
  const db = createFakeDb({});
  const session = await store.createSession(db, 'u1', 't');
  const rows = seedMessages(db, session._id, 'u1', 8);
  for (const row of rows) {
    const copy = Object.assign({}, row);
    delete copy._id;
    const saved = await store.appendMessage(db, copy);
    row._id = saved._id;
  }
  session.messageCount = 8;
  const before = await store.getMessages(db, session._id);
  const out = await compressSession({
    db,
    config,
    session,
    messages: before,
    keepRecent: 2,
    expectedVersion: 0,
    llmChat: async () => ({ content: '摘要：用户问了 8 条消息。' }),
  });
  assert.strictEqual(out.compressed, 6);
  assert.strictEqual(out.summaryVersion, 1);
  const fresh = await store.getSession(db, 'u1', session._id);
  assert.strictEqual(fresh.summaryVersion, 1);
  assert.ok(fresh.summary.includes('摘要'));
  const messages = await store.getMessages(db, session._id);
  assert.strictEqual(messages.filter((m) => m.archived).length, 6);
  assert.strictEqual(messages.filter((m) => !m.archived).length, 2);

  // 再追加 4 条未归档消息，用旧版本号压缩 → 必须 CAS 冲突
  for (let i = 9; i <= 12; i += 1) {
    await store.appendMessage(
      db,
      store.messageDoc({ sessionId: session._id, userId: 'u1', role: i % 2 ? 'user' : 'assistant', content: `more-${i}`, seq: i })
    );
  }
  const later = await store.getMessages(db, session._id);
  await assert.rejects(
    () =>
      compressSession({
        db,
        config,
        session: fresh,
        messages: later,
        keepRecent: 2,
        expectedVersion: 0,
        llmChat: async () => ({ content: 'x' }),
      }),
    (e) => e.code === 'CONFLICT'
  );
});

test('压缩：消息不足 keepRecent 时不做任何事', async () => {
  const db = createFakeDb({});
  const session = await store.createSession(db, 'u1', 't');
  const out = await compressSession({ db, config, session, messages: [], keepRecent: 6 });
  assert.strictEqual(out.compressed, 0);
});

test('限流：分钟/日/全局/预算', async () => {
  const db = createFakeDb({});
  await store.consumeQuota({ db, userId: 'u1', limits: config.limits });
  await store.consumeQuota({ db, userId: 'u1', limits: config.limits });
  await assert.rejects(
    () => store.consumeQuota({ db, userId: 'u1', limits: config.limits }),
    (e) => e.code === 'AI_RATE_LIMIT'
  );

  const db2 = createFakeDb({});
  await store.addCost(db2, 2);
  await assert.rejects(
    () => store.consumeQuota({ db: db2, userId: 'u1', limits: config.limits }),
    (e) => e.code === 'AI_QUOTA'
  );
});

test('日限额：第 N+1 次返回 AI_DAILY_LIMIT；误扣可退款后继续使用', async () => {
  const db = createFakeDb({});
  const limits = Object.assign({}, config.limits, {
    userPerMinute: 100,
    userPerDay: 1,
    globalPerDay: 100,
  });
  const first = await store.consumeQuota({ db, userId: 'u1', limits });
  const dayId = `u:u1:${store.dayKey(Date.now())}`;
  const globalId = `g:${store.dayKey(Date.now())}`;
  assert.strictEqual(db.get('ai_usage', dayId).count, 1);
  assert.strictEqual(db.get('ai_usage', globalId).count, 1);

  await assert.rejects(
    () => store.consumeQuota({ db, userId: 'u1', limits }),
    (e) => e.code === 'AI_DAILY_LIMIT' && e.msgKey === 'err.ai.quota'
  );
  assert.strictEqual(db.get('ai_usage', dayId).count, 1, '被拒绝的请求必须回滚，不额外占用日额度');
  assert.strictEqual(db.get('ai_usage', globalId).count, 1, '拒绝时全局计数也必须回滚');

  await store.refundQuota(db, first);
  assert.strictEqual(db.get('ai_usage', dayId).count, 0);
  assert.strictEqual(db.get('ai_usage', globalId).count, 0);
  await store.consumeQuota({ db, userId: 'u1', limits });
  assert.strictEqual(db.get('ai_usage', dayId).count, 1);
});

test('分钟限额与并发繁忙是不同错误码', async () => {
  const db = createFakeDb({});
  const limits = Object.assign({}, config.limits, {
    userPerMinute: 1,
    userPerDay: 100,
    globalPerDay: 100,
  });
  await store.consumeQuota({ db, userId: 'u1', limits });
  await assert.rejects(
    () => store.consumeQuota({ db, userId: 'u1', limits }),
    (e) => e.code === 'AI_RATE_LIMIT' && e.msgKey === 'err.ai.rateLimit'
  );
});

test('活跃流租约：获取/续租/释放/过期可抢占', async () => {
  const db = createFakeDb({});
  assert.strictEqual(await store.acquireLease(db, 'u1', 1000, 60), true);
  assert.strictEqual(await store.acquireLease(db, 'u1', 2000, 60), false);
  await store.releaseLease(db, 'u1');
  assert.strictEqual(await store.acquireLease(db, 'u1', 3000, 60), true);
  // 过期后可重新获取
  assert.strictEqual(await store.acquireLease(db, 'u1', 70000, 60), true);
});

test('停止标记', async () => {
  const db = createFakeDb({});
  assert.strictEqual(await store.isStopped(db, 'r1'), false);
  await store.markStop(db, 'r1');
  assert.strictEqual(await store.isStopped(db, 'r1'), true);
});

test('缓存写入不带 _id，读取按过期时间判断', async () => {
  const db = createFakeDb({});
  await store.putCache(db, 'k1', { userId: 'u1', content: 'hi' }, 60);
  const cached = await store.getCache(db, 'k1');
  assert.strictEqual(cached.content, 'hi');
  assert.strictEqual(cached._id, 'k1');
  assert.ok(cached.expiresAt > Date.now());
});

test('token 估算：中文/英文', () => {
  assert.ok(estimateTokens('你好世界') > 0);
  assert.ok(estimateTokens('hello world') > 0);
  assert.ok(estimateTokens('你好世界') >= 2);
});


test('配额：先原子 inc 再判定，并发超额会回滚且不超限', async () => {
  const db = createFakeDb({});
  const limits = Object.assign({}, config.limits, { userPerMinute: 1 });
  const results = await Promise.allSettled([
    store.consumeQuota({ db, userId: 'u1', limits }),
    store.consumeQuota({ db, userId: 'u1', limits }),
  ]);
  assert.strictEqual(results.filter((r) => r.status === 'fulfilled').length, 1);
  const minuteId = `m:u1:${store.minuteKey(Date.now())}`;
  const doc = db.get('ai_usage', minuteId);
  assert.ok((doc && doc.count) <= 1);
});

test('租约：maxActiveStreamsPerUser=2 时最多两个活跃流，释放后可再取', async () => {
  const db = createFakeDb({});
  assert.strictEqual(await store.acquireLease(db, 'u1', 1000, 60, 2), true);
  assert.strictEqual(await store.acquireLease(db, 'u1', 1000, 60, 2), true);
  assert.strictEqual(await store.acquireLease(db, 'u1', 1000, 60, 2), false);
  await store.releaseLease(db, 'u1');
  assert.strictEqual(await store.acquireLease(db, 'u1', 1000, 60, 2), true);
});

test('租约：renewLease 延长活跃流', async () => {
  const db = createFakeDb({});
  await store.acquireLease(db, 'u1', 1000, 60, 1);
  await store.renewLease(db, 'u1', 20000, 60);
  const doc = db.get('ai_usage', 'lease:u1');
  assert.ok(doc.activeUntil >= 80000);
  assert.strictEqual(doc.active, 1);
});

test('TTL 清理：删除过期用量/缓存，保留未过期文档', async () => {
  const db = createFakeDb({
    ai_usage: [
      { _id: 'old-stop', expiresAt: 10 },
      { _id: 'live', expiresAt: 999999 },
    ],
    ai_cache: [
      { _id: 'old-cache', expiresAt: 10, content: 'x' },
      { _id: 'live-cache', expiresAt: 999999, content: 'y' },
    ],
  });
  const removed = await store.cleanupExpired(db, 100);
  assert.strictEqual(removed, 2);
  assert.strictEqual(db.get('ai_usage', 'old-stop'), null);
  assert.ok(db.get('ai_usage', 'live'));
  assert.strictEqual(db.get('ai_cache', 'old-cache'), null);
  assert.ok(db.get('ai_cache', 'live-cache'));
});

test('注销 tombstone：写入/检查/清除', async () => {
  const db = createFakeDb({});
  await store.markTombstone(db, 'u1', 60, Date.now());
  assert.strictEqual(await store.isTombstoned(db, 'u1'), true); // 当前时间小于 expiresAt
  await store.clearTombstone(db, 'u1');
  assert.strictEqual(await store.isTombstoned(db, 'u1'), false);
});


test('空会话删除：另一台设备 24h 内有草稿标记时拒绝 emptyOnly 删除', async () => {
  const db = createFakeDb({
    ai_sessions: [{ _id: 's1', userId: 'u1', messageCount: 0, draftAt: Date.now() }],
  });
  await store.setDraftActive(db, 'u1', 's1', true, Date.now());
  const out = await store.deleteSession(db, 'u1', 's1', { emptyOnly: true });
  assert.strictEqual(out.deleted, false);
  assert.ok(db.get('ai_sessions', 's1'));

  const db2 = createFakeDb({
    ai_sessions: [{ _id: 's2', userId: 'u1', messageCount: 0, draftAt: Date.now() - 25 * 3600 * 1000 }],
  });
  const out2 = await store.deleteSession(db2, 'u1', 's2', { emptyOnly: true });
  assert.strictEqual(out2.deleted, true);
  assert.strictEqual(db2.get('ai_sessions', 's2'), null);
});
