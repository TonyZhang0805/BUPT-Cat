'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

function loadChatPage({ getMessages, chatStream }) {
  const storage = {};
  global.wx = {
    getStorageSync: (k) => storage[k] || '',
    setStorageSync: (k, v) => {
      storage[k] = v;
    },
    removeStorageSync: (k) => {
      delete storage[k];
    },
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    getSystemInfoSync: () => ({ platform: 'devtools' }),
    showToast: () => {},
    showModal: () => {},
    navigateBack: () => {},
    reLaunch: () => {},
    cloud: { callHTTPFunction: () => {} },
  };
  const aiApiPath = require.resolve('../../../miniprogram/utils/ai-api');
  const aiApi = require(aiApiPath);
  aiApi.getMessages = getMessages;
  aiApi.chatStream = chatStream;
  let def = null;
  global.Page = (d) => {
    def = d;
  };
  delete require.cache[require.resolve('../../../miniprogram/pages/ai-chat/index')];
  require('../../../miniprogram/pages/ai-chat/index');
  const page = Object.assign(
    {
      data: JSON.parse(JSON.stringify(def.data)),
      setData(patch) {
        Object.assign(this.data, patch);
      },
    },
    def
  );
  page.data.sessionId = 's1';
  page.data.txt = {
    phaseConnecting: 'connecting',
    phaseThinking: 'thinking',
    phaseCompress: 'compress',
    partial: 'partial',
    copied: 'copied',
    summaryTitle: 'summary',
    summaryClear: 'clear',
    summaryCleared: 'cleared',
    copied: 'copied',
  };
  return { page, storage, def };
}

test('chat 页：load 在途时发送，不会被历史响应覆盖，done 后退出 streaming', async () => {
  let resolveLoad;
  let streamEvent = null;
  const loadPromise = new Promise((resolve) => {
    resolveLoad = resolve;
  });
  const { page } = loadChatPage({
    getMessages: () => loadPromise,
    chatStream: ({ onEvent }) => {
      streamEvent = onEvent;
      return { requestId: 'r1', stop() {} };
    },
  });
  const load = page.load();
  page.data.input = '问题';
  page.onSend();
  assert.strictEqual(page.data.streaming, true);
  resolveLoad({ session: {}, messages: [] });
  await load;
  assert.strictEqual(page.data.messages.length, 2);
  streamEvent('done', {});
  assert.strictEqual(page.data.streaming, false);
  assert.strictEqual(page.data.messages[1].status, 'ok');
});

test('chat 页：首次发送在服务端落库前失败，保留 aiNew 供列表清理空会话', () => {
  let streamEvent = null;
  const { page, storage } = loadChatPage({
    getMessages: async () => ({ session: {}, messages: [] }),
    chatStream: ({ onEvent }) => {
      streamEvent = onEvent;
      return { requestId: 'r1', stop() {} };
    },
  });
  page.data.isNewSession = true;
  storage['aiNew:s1'] = '1';
  page.data.input = '问题';
  page.onSend();
  streamEvent('error', { code: 'AI_QUOTA', msgKey: 'err.ai.quota' });
  page.onUnload();
  assert.strictEqual(storage['aiNew:s1'], '1');
});


test('chat 页：重试不追加第二条 user 消息，使用 retryOf 原地重生成', () => {
  let captured = null;
  const { page } = loadChatPage({
    getMessages: async () => ({ session: {}, messages: [] }),
    chatStream: (args) => {
      captured = args;
      return { requestId: 'r2', stop() {} };
    },
  });
  page.data.messages = [
    { key: 'u1', role: 'user', content: '问题', status: 'ok', serverId: 'm1' },
    { key: 'a1', role: 'assistant', content: '失败', status: 'error' },
  ];
  page.data.input = '';
  page.onRetry();
  assert.strictEqual(captured.retryOf, 'm1');
  assert.strictEqual(page.data.messages.length, 2);
  assert.strictEqual(page.data.messages[0].role, 'user');
  assert.strictEqual(page.data.messages[0].content, '问题');
  assert.strictEqual(page.data.messages[1].role, 'assistant');
  assert.strictEqual(page.data.messages[1].status, 'streaming');
});
