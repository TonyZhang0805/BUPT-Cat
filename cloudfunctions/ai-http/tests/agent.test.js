'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createFakeDb } = require('../../api/tests/fake-db');
const { normalizeConfig } = require('../config');
const store = require('../store');
const { runChat } = require('../agent');

const config = normalizeConfig({
  providers: [
    {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'test-key',
      maxOutputTokens: 200,
    },
  ],
  cache: { enabled: true, ttlSec: 60 },
});

function rawCat() {
  return {
    _id: 'c1',
    name: '橘座',
    campus: 'xitucheng',
    sex: 'male',
    breed: 'orange',
    intro: '食堂常驻',
    location: '西土城 · 食堂',
    likeTotal: 3,
    favoriteTotal: 1,
    personalityTags: ['foodie'],
    photos: [],
    status: 'approved',
    deleted: false,
    createdAt: 1000,
  };
}

function makeCallApi() {
  return async (action, payload) => {
    if (action === 'listCats') return { cats: [rawCat()] };
    if (action === 'getStats') {
      return { total: 1, existing: 1, adopted: 0, missing: 0, catStar: 0, neuter: {}, adoption: {}, gender: {}, month: {}, breeds: [] };
    }
    if (action === 'getCat') return { cat: rawCat(), relations: [] };
    throw new Error(`unexpected ${action}`);
  };
}

function makeWriter() {
  const events = [];
  return {
    events,
    send(event, data) {
      events.push({ event, data });
    },
    ping() {},
    end() {},
  };
}

async function prepare(db, question) {
  const session = await store.createSession(db, 'u1', '新对话');
  await store.appendMessage(
    db,
    store.messageDoc({ sessionId: session._id, userId: 'u1', role: 'user', content: question, seq: 1 })
  );
  session.messageCount = 1;
  const messages = await store.getMessages(db, session._id);
  return { session, messages };
}

test('Agent：工具调用 → 终答 → refs/done/落库', async () => {
  const db = createFakeDb({});
  const { session, messages } = await prepare(db, '全校有几只猫？');
  let calls = 0;
  const llm = {
    async streamChat({ onDelta }) {
      calls += 1;
      if (calls === 1) {
        return {
          content: '',
          toolCalls: [{ id: 't1', function: { name: 'getStats', arguments: '{"scope":"all"}' } }],
          usage: { in: 10, out: 5 },
          finishReason: 'tool_calls',
        };
      }
      const text = '橘座很可爱，全校共 1 只猫。';
      onDelta(text);
      return { content: text, toolCalls: [], usage: { in: 20, out: 10 }, finishReason: 'stop' };
    },
  };
  const writer = makeWriter();
  const result = await runChat({
    db,
    config,
    user: { _id: 'u1', role: 'user' },
    session,
    messages,
    question: '全校有几只猫？',
    lang: 'zh',
    requestId: 'r1',
    writer,
    deadline: Date.now() + 30000,
    deps: {
      callApi: makeCallApi(),
      llm,
      search: async () => ({ results: [] }),
      now: () => Date.now(),
      isStopped: async () => false,
    },
  });

  assert.strictEqual(calls, 2);
  assert.ok(result.content.includes('橘座'));
  assert.deepStrictEqual(result.refs.map((r) => r.name), ['橘座']);
  const events = writer.events.map((e) => e.event);
  assert.ok(events.includes('status'));
  assert.ok(events.includes('delta'));
  assert.ok(events.includes('refs'));
  assert.ok(events.includes('done'));

  const saved = await store.getMessages(db, session._id);
  const assistant = saved.find((m) => m.role === 'assistant');
  assert.ok(assistant);
  assert.strictEqual(assistant.status, 'ok');
  assert.ok(assistant.content.includes('橘座'));
  const fresh = await store.getSession(db, 'u1', session._id);
  assert.strictEqual(fresh.messageCount, 2);
});

test('Agent：首轮命中缓存时不再调模型，done.cached=true', async () => {
  const db = createFakeDb({});
  let llmCalls = 0;
  const llm = {
    async streamChat() {
      llmCalls += 1;
      return { content: '全校共 1 只猫。', toolCalls: [], usage: { in: 10, out: 5 }, finishReason: 'stop' };
    },
  };
  const deps = {
    callApi: makeCallApi(),
    llm,
    search: async () => ({ results: [] }),
    now: () => Date.now(),
    isStopped: async () => false,
  };
  const q = '全校有几只猫？';
  const first = await prepare(db, q);
  await runChat({
    db,
    config,
    user: { _id: 'u1', role: 'user' },
    session: first.session,
    messages: first.messages,
    question: q,
    lang: 'zh',
    requestId: 'r1',
    writer: makeWriter(),
    deadline: Date.now() + 30000,
    deps,
  });
  assert.strictEqual(llmCalls, 1);

  const second = await prepare(db, q);
  const writer2 = makeWriter();
  const result = await runChat({
    db,
    config,
    user: { _id: 'u1', role: 'user' },
    session: second.session,
    messages: second.messages,
    question: q,
    lang: 'zh',
    requestId: 'r2',
    writer: writer2,
    deadline: Date.now() + 30000,
    deps,
  });
  assert.strictEqual(llmCalls, 1, 'cache hit must not call model');
  assert.strictEqual(result.cached, true);
  assert.strictEqual(writer2.events.find((e) => e.event === 'done').data.cached, true);
});

test('Agent：输出敏感串时 Guard 阻断并发 error 事件', async () => {
  const db = createFakeDb({});
  const { session, messages } = await prepare(db, '看看照片');
  const llm = {
    async streamChat({ onDelta }) {
      onDelta('这张照片在 cloud://abc 里。');
      return { content: '这张照片在 cloud://abc 里。', toolCalls: [], usage: null, finishReason: 'stop' };
    },
  };
  const writer = makeWriter();
  const result = await runChat({
    db,
    config,
    user: { _id: 'u1', role: 'user' },
    session,
    messages,
    question: '看看照片',
    lang: 'zh',
    requestId: 'r3',
    writer,
    deadline: Date.now() + 30000,
    deps: {
      callApi: makeCallApi(),
      llm,
      search: async () => ({ results: [] }),
      now: () => Date.now(),
      isStopped: async () => false,
    },
  });
  assert.ok(result.error);
  assert.strictEqual(result.error.code, 'AI_UNAVAILABLE');
  const errorEvent = writer.events.find((e) => e.event === 'error');
  assert.ok(errorEvent);
  const saved = await store.getMessages(db, session._id);
  assert.strictEqual(saved.filter((m) => m.role === 'assistant').length, 1);
});

test('Agent：模型多 provider 在首包前 fallback', async () => {
  const db = createFakeDb({});
  const cfg = normalizeConfig({
    providers: [
      { id: 'a', baseUrl: 'https://a.example/v1', model: 'm1', apiKey: 'k1' },
      { id: 'b', baseUrl: 'https://b.example/v1', model: 'm2', apiKey: 'k2' },
    ],
    cache: { enabled: false },
  });
  const { session, messages } = await prepare(db, '你好');
  const tried = [];
  const llm = {
    async streamChat({ provider, onDelta }) {
      tried.push(provider.id);
      if (provider.id === 'a') throw new Error('down');
      onDelta('喵');
      return { content: '喵', toolCalls: [], usage: null, finishReason: 'stop' };
    },
  };
  const result = await runChat({
    db,
    config: cfg,
    user: { _id: 'u1', role: 'user' },
    session,
    messages,
    question: '你好',
    lang: 'zh',
    requestId: 'r4',
    writer: makeWriter(),
    deadline: Date.now() + 30000,
    deps: {
      callApi: makeCallApi(),
      llm,
      search: async () => ({ results: [] }),
      now: () => Date.now(),
      isStopped: async () => false,
    },
  });
  assert.deepStrictEqual(tried, ['a', 'b']);
  assert.strictEqual(result.content, '喵');
});
