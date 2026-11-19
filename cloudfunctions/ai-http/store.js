'use strict';

const crypto = require('crypto');
const { AppError } = require('./errors');

const MONTH_OFFSET_MS = 8 * 60 * 60 * 1000;
const SESSIONS = 'ai_sessions';
const MESSAGES = 'ai_messages';
const USAGE = 'ai_usage';
const CACHE = 'ai_cache';

function dayKey(now) {
  const d = new Date((now || Date.now()) + MONTH_OFFSET_MS);
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return `${d.getUTCFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`;
}

function minuteKey(now) {
  const d = new Date((now || Date.now()) + MONTH_OFFSET_MS);
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const h = d.getUTCHours();
  const min = d.getUTCMinutes();
  const p = (n) => (n < 10 ? `0${n}` : String(n));
  return `${d.getUTCFullYear()}-${p(m)}-${p(day)}-${p(h)}-${p(min)}`;
}

async function removeWhere(db, collection, where) {
  let total = 0;
  for (let i = 0; i < 100; i += 1) {
    const res = await db.collection(collection).where(where).remove();
    const removed = (res && res.stats && res.stats.removed) || 0;
    total += removed;
    if (!removed) return total;
  }
  return total;
}

async function getDoc(db, collection, id) {
  try {
    const res = await db.collection(collection).doc(id).get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

async function setDoc(db, collection, id, data) {
  await db.collection(collection).doc(id).set({ data });
}

// ---------- 会话与消息 ----------

async function createSession(db, userId, title, now) {
  const ts = now || Date.now();
  const doc = {
    userId,
    title: String(title || '新对话').slice(0, 40),
    summary: '',
    summaryTokens: 0,
    summaryVersion: 0,
    messageCount: 0,
    archivedCount: 0,
    lastPreview: '',
    createdAt: ts,
    updatedAt: ts,
  };
  const res = await db.collection(SESSIONS).add({ data: doc });
  return Object.assign({ _id: res._id }, doc);
}

async function listSessions(db, userId, limit) {
  const res = await db
    .collection(SESSIONS)
    .where({ userId })
    .orderBy('updatedAt', 'desc')
    .limit(limit || 50)
    .get();
  return (res && res.data) || [];
}

async function getSession(db, userId, sessionId) {
  const session = await getDoc(db, SESSIONS, sessionId);
  if (!session || session.userId !== userId) throw new AppError('NOT_FOUND', 'err.NOT_FOUND', 404);
  return session;
}

async function getMessages(db, sessionId, limit) {
  const res = await db
    .collection(MESSAGES)
    .where({ sessionId })
    .orderBy('seq', 'desc')
    .limit(limit || 200)
    .get();
  const rows = (res && res.data) || [];
  return rows.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
}

function messageDoc({ sessionId, userId, role, content, status, refs, sources, model, promptVersion, tokensIn, tokensOut, requestId, seq, now }) {
  return {
    sessionId,
    userId,
    role,
    content: String(content || '').slice(0, 5000),
    status: status || 'ok',
    refs: refs || [],
    sources: sources || [],
    model: model || null,
    promptVersion: promptVersion || null,
    tokensIn: tokensIn || 0,
    tokensOut: tokensOut || 0,
    archived: false,
    requestId: requestId || null,
    seq,
    createdAt: now || Date.now(),
  };
}

async function appendMessage(db, doc) {
  const res = await db.collection(MESSAGES).add({ data: doc });
  return Object.assign({ _id: res._id }, doc);
}

async function updateSession(db, sessionId, data) {
  await db.collection(SESSIONS).doc(sessionId).update({ data });
}

async function setDraftActive(db, userId, sessionId, active, now) {
  const session = await getSession(db, userId, sessionId);
  const ts = now || Date.now();
  if (active) {
    await updateSession(db, sessionId, { draftAt: ts, draftActive: true });
  } else {
    // 只清本会话的草稿标记；不清 draftAt，保留最近编辑时间用于跨设备保护。
    await updateSession(db, sessionId, { draftActive: false, draftClearedAt: ts });
  }
  return { draftActive: !!active };
}

async function deleteSession(db, userId, sessionId, options) {
  const session = await getSession(db, userId, sessionId);
  if (options && options.emptyOnly) {
    const recentDraft = session.draftAt && session.draftAt > Date.now() - 24 * 3600 * 1000;
    if ((session.messageCount || 0) > 0 || recentDraft) {
      return { deleted: false, messages: 0, cache: 0, reason: (session.messageCount || 0) > 0 ? 'notEmpty' : 'draftActive' };
    }
  }
  const messages = await removeWhere(db, MESSAGES, { sessionId });
  let cache = 0;
  try {
    cache = await removeWhere(db, CACHE, { sessionId });
  } catch (e) {
    cache = 0;
  }
  await db.collection(SESSIONS).doc(sessionId).remove();
  return { deleted: true, messages, cache };
}

async function clearSummary(db, userId, sessionId) {
  const session = await getSession(db, userId, sessionId);
  await updateSession(db, sessionId, {
    summary: '',
    summaryTokens: 0,
    summaryVersion: (session.summaryVersion || 0) + 1,
    archivedCount: 0,
    updatedAt: Date.now(),
  });
  // 清摘要时把归档消息恢复为未归档；按 100 条分页，避免一次更新上限漏消息。
  try {
    for (let i = 0; i < 100; i += 1) {
      const rows = await db
        .collection(MESSAGES)
        .where({ sessionId, archived: true })
        .limit(100)
        .get();
      const list = ((rows && rows.data) || []).map((m) => m._id).filter(Boolean);
      if (!list.length) break;
      const cmd = db.command || {};
      const cond = cmd.in ? cmd.in(list) : list;
      await db.collection(MESSAGES).where({ _id: cond }).update({ data: { archived: false } });
    }
  } catch (e) {
    /* 没有归档消息时忽略 */
  }
  return { cleared: true };
}

async function archiveMessages(db, ids) {
  const list = (ids || []).filter(Boolean);
  if (!list.length) return 0;
  const cmd = db.command || {};
  let total = 0;
  // 云数据库单次 in/update 有条数上限，按 100 分页避免长会话只归档一部分。
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const cond = cmd.in ? cmd.in(chunk) : chunk;
    const res = await db
      .collection(MESSAGES)
      .where({ _id: cond, archived: false })
      .update({ data: { archived: true } });
    total += (res && res.stats && res.stats.updated) || 0;
  }
  return total;
}

// ---------- 注销 tombstone ----------
// 注销时先写入一个短 TTL 的纯标记，阻断注销瞬间仍在运行的 AI 流继续写消息/会话。
const TOMBSTONE_PREFIX = 'tombstone:';

async function markTombstone(db, userId, ttlSec, now) {
  const ts = now || Date.now();
  await setDoc(db, USAGE, `${TOMBSTONE_PREFIX}${userId}`, {
    userId: '__tombstone__',
    deletedUserId: userId,
    createdAt: ts,
    updatedAt: ts,
    expiresAt: ts + (ttlSec || 180) * 1000,
  });
}

async function clearTombstone(db, userId) {
  try {
    await db.collection(USAGE).doc(`${TOMBSTONE_PREFIX}${userId}`).remove();
  } catch (e) {
    /* ignore */
  }
}

async function isTombstoned(db, userId) {
  const doc = await getDoc(db, USAGE, `${TOMBSTONE_PREFIX}${userId}`);
  return !!(doc && (!doc.expiresAt || doc.expiresAt > Date.now()));
}

// ---------- 限额 / 预算 / 租约 / 停止 ----------

async function incDoc(db, id, userId, fields, ttlSec, now) {
  const ts = now || Date.now();
  const cmd = db.command || {};
  const data = Object.assign({ userId, updatedAt: ts, createdAt: ts }, fields);
  if (ttlSec) data.expiresAt = ts + ttlSec * 1000;
  try {
    await db.collection(USAGE).add({ data: Object.assign({ _id: id }, data) });
  } catch (e) {
    const patch = {};
    for (const key of Object.keys(fields)) {
      const value = fields[key];
      if (typeof value === 'number' && cmd.inc) patch[key] = cmd.inc(value);
      else patch[key] = value;
    }
    patch.updatedAt = ts;
    if (ttlSec) patch.expiresAt = ts + ttlSec * 1000;
    await db.collection(USAGE).doc(id).update({ data: patch });
  }
  return getDoc(db, USAGE, id);
}

async function readCounter(db, id) {
  const doc = await getDoc(db, USAGE, id);
  return doc || null;
}

function isDuplicateError(e) {
  if (!e) return false;
  const code = e.errCode !== undefined ? e.errCode : e.code;
  return String(code) === '-502005' || /duplicate|already exists|已存在/i.test(String(e.errMsg || e.message || ''));
}

async function decrementCounter(db, id, field) {
  try {
    const cmd = db.command || {};
    const data = {};
    data[field] = cmd.inc ? cmd.inc(-1) : 0;
    await db.collection(USAGE).doc(id).update({ data });
  } catch (e) {
    /* 回滚失败时只能靠 TTL 自然过期；不再二次抛错覆盖原错误 */
  }
}

async function consumeQuota({ db, userId, limits, now }) {
  const ts = now || Date.now();
  const minuteId = `m:${userId}:${minuteKey(ts)}`;
  const dayId = `u:${userId}:${dayKey(ts)}`;
  const globalId = `g:${dayKey(ts)}`;
  const specs = [
    { id: minuteId, field: 'count', ttl: 180 },
    { id: dayId, field: 'count', ttl: 3 * 24 * 3600 },
    { id: globalId, field: 'count', ttl: 3 * 24 * 3600 },
  ];

  // 先原子 inc 再判定，超额回滚：并发时不会出现「都读到旧值 → 全部放行」。
  const touched = [];
  try {
    for (const spec of specs) {
      const doc = await incDoc(db, spec.id, spec.id === globalId ? '__global__' : userId, { [spec.field]: 1 }, spec.ttl, ts);
      if (!doc) throw new Error('quota counter read failed');
      touched.push(spec);
    }
  } catch (e) {
    await Promise.all(touched.map((spec) => decrementCounter(db, spec.id, spec.field)));
    throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'quota storage unavailable');
  }

  const [minute, day, global] = await Promise.all([
    readCounter(db, minuteId),
    readCounter(db, dayId),
    readCounter(db, globalId),
  ]);
  let code = '';
  let msgKey = '';
  if (!minute || (minute.count || 0) > limits.userPerMinute) {
    code = 'AI_RATE_LIMIT';
    msgKey = 'err.ai.rateLimit';
  } else if (!day || (day.count || 0) > limits.userPerDay) {
    // 日额度是「今天不能再用」，不是「问得太快」；错误码/文案必须区分，
    // 否则用户会反复重试到第二天，误以为 AI 永久坏了。
    // msgKey 先用旧客户端已存在的额度文案做兼容；新客户端按 code 覆盖为更准确的文案。
    code = 'AI_DAILY_LIMIT';
    msgKey = 'err.ai.quota';
  } else if (!global || (global.count || 0) > limits.globalPerDay) {
    code = 'AI_QUOTA';
    msgKey = 'err.ai.quota';
  } else if ((global.cny || 0) >= limits.dailyBudgetCny) {
    code = 'AI_QUOTA';
    msgKey = 'err.ai.quota';
  }
  if (code) {
    await Promise.all(specs.map((spec) => decrementCounter(db, spec.id, spec.field)));
    throw new AppError(code, msgKey, 429);
  }
  return { minuteId, dayId, globalId };
}

// 失败请求（模型未产出任何正文）退还本次占用的配额；
// 否则连续的网络/模型故障会静默吃掉日额度，最后表现为「突然永久限流」。
async function refundQuota(db, quota) {
  if (!quota) return;
  await Promise.all(
    [
      [quota.minuteId, 'count'],
      [quota.dayId, 'count'],
      [quota.globalId, 'count'],
    ]
      .filter(([id]) => !!id)
      .map(([id, field]) => decrementCounter(db, id, field))
  );
}

async function addCost(db, cny, now) {
  if (!cny || cny <= 0) return;
  const id = `g:${dayKey(now)}`;
  await incDoc(db, id, '__global__', { cny: Math.round(cny * 100000) / 100000 }, 3 * 24 * 3600, now);
}

async function acquireLease(db, userId, now, ttlSec, maxActive) {
  const ts = now || Date.now();
  const id = `lease:${userId}`;
  const ttl = ttlSec || 60;
  const until = ts + ttl * 1000;
  const max = Math.max(1, Number(maxActive) || 1);
  const cmd = db.command || {};

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await getDoc(db, USAGE, id);
    if (!current) {
      try {
        await db.collection(USAGE).add({
          data: {
            _id: id,
            userId,
            active: 1,
            activeUntil: until,
            createdAt: ts,
            updatedAt: ts,
            expiresAt: until,
          },
        });
        return true;
      } catch (e) {
        if (isDuplicateError(e)) continue;
        throw e;
      }
    }
    const active = Number(current.active || 1);
    const currentUntil = Number(current.activeUntil || 0);
    if (currentUntil > ts) {
      if (active >= max) return false;
      const cond = { _id: id, activeUntil: currentUntil, active };
      const res = await db
        .collection(USAGE)
        .where(cond)
        .update({ data: { active: cmd.inc ? cmd.inc(1) : active + 1, activeUntil: Math.max(currentUntil, until), updatedAt: ts, expiresAt: Math.max(currentUntil, until) } });
      if (res && res.stats && res.stats.updated) return true;
      continue;
    }
    // 过期：CAS 抢到者把计数重置为 1
    const res = await db
      .collection(USAGE)
      .where({ _id: id, activeUntil: currentUntil })
      .update({ data: { active: 1, activeUntil: until, updatedAt: ts, expiresAt: until } });
    if (res && res.stats && res.stats.updated) return true;
  }
  return false;
}

async function renewLease(db, userId, now, ttlSec) {
  const ts = now || Date.now();
  const until = ts + (ttlSec || 60) * 1000;
  try {
    const cmd = db.command || {};
    const cond = { _id: `lease:${userId}` };
    if (cmd.gt) cond.active = cmd.gt(0);
    await db
      .collection(USAGE)
      .where(cond)
      .update({ data: { activeUntil: until, updatedAt: ts, expiresAt: until } });
  } catch (e) {
    /* 租约文档丢失时由下一次 acquire 处理 */
  }
}

async function releaseLease(db, userId) {
  const id = `lease:${userId}`;
  try {
    const cmd = db.command || {};
    const cond = { _id: id };
    if (cmd.gt) cond.active = cmd.gt(1);
    const res = await db
      .collection(USAGE)
      .where(cond)
      .update({ data: { active: cmd.inc ? cmd.inc(-1) : 1, updatedAt: Date.now() } });
    if (!(res && res.stats && res.stats.updated)) {
      await db.collection(USAGE).doc(id).update({ data: { active: 0, activeUntil: 0, updatedAt: Date.now() } });
    }
  } catch (e) {
    /* ignore */
  }
}

async function cleanupExpired(db, now) {
  const ts = now || Date.now();
  const cmd = db.command || {};
  if (!cmd.lt) return 0;
  let removed = 0;
  for (const collection of [USAGE, CACHE]) {
    try {
      for (let i = 0; i < 10; i += 1) {
        const res = await db.collection(collection).where({ expiresAt: cmd.lt(ts) }).remove();
        const n = (res && res.stats && res.stats.removed) || 0;
        removed += n;
        if (!n) break;
      }
    } catch (e) {
      /* 集合不存在/清理失败不阻塞请求 */
    }
  }
  return removed;
}

async function markStop(db, requestId, now) {
  const ts = now || Date.now();
  await setDoc(db, USAGE, `stop:${requestId}`, {
    userId: '__system__',
    stoppedAt: ts,
    expiresAt: ts + 120000,
    createdAt: ts,
    updatedAt: ts,
  });
}

async function isStopped(db, requestId) {
  const doc = await getDoc(db, USAGE, `stop:${requestId}`);
  return !!(doc && doc.stoppedAt && (!doc.expiresAt || doc.expiresAt > Date.now()));
}

// ---------- 缓存 ----------

function cacheKey(parts) {
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

async function getCache(db, key, now) {
  const doc = await getDoc(db, CACHE, key);
  if (!doc) return null;
  if (doc.expiresAt && doc.expiresAt < (now || Date.now())) return null;
  return doc;
}

async function putCache(db, key, data, ttlSec) {
  const ts = Date.now();
  const doc = Object.assign({}, data, {
    createdAt: ts,
    updatedAt: ts,
    expiresAt: ts + (ttlSec || 3600) * 1000,
  });
  // 云数据库 doc.set 的 data 里不能带 _id（由文档路径决定）
  delete doc._id;
  await db.collection(CACHE).doc(key).set({ data: doc });
}

module.exports = {
  SESSIONS,
  MESSAGES,
  USAGE,
  CACHE,
  dayKey,
  minuteKey,
  removeWhere,
  createSession,
  listSessions,
  getSession,
  getMessages,
  messageDoc,
  appendMessage,
  updateSession,
  deleteSession,
  setDraftActive,
  clearSummary,
  archiveMessages,
  consumeQuota,
  refundQuota,
  addCost,
  acquireLease,
  renewLease,
  releaseLease,
  markTombstone,
  clearTombstone,
  isTombstoned,
  cleanupExpired,
  markStop,
  isStopped,
  cacheKey,
  getCache,
  putCache,
};
