const { t, getLang } = require('../../utils/i18n');
const { requireLogin } = require('../../utils/auth-guard');
const { keyForError } = require('../../utils/errors');
const { getDraft, setDraft, clearDraft, markPendingDelete, clearPendingDelete, markNewSession, isNewSession, clearNewSession } = require('../../utils/ai-draft');
const {
  getMessages,
  chatStream,
  deleteSession,
  setDraftActive,
  compress,
  clearSummary,
} = require('../../utils/ai-api');

const TOOL_KEYS = {
  listCats: 'ai.tool.listCats',
  getCat: 'ai.tool.getCat',
  getComments: 'ai.tool.getComments',
  getStats: 'ai.tool.getStats',
  getMyFavorites: 'ai.tool.getMyFavorites',
  getMyLikes: 'ai.tool.getMyLikes',
  getBreedCatalog: 'ai.tool.getBreedCatalog',
  webSearch: 'ai.tool.webSearch',
};

function decorateRefs(refs) {
  return (refs || []).map((cat) =>
    Object.assign({}, cat, {
      campusLabel: cat.campus === 'xitucheng' || cat.campus === 'shahe' ? t(`tab.${cat.campus}`) : '',
    })
  );
}

function buildText() {  return {
    title: t('ai.title'),
    placeholder: t('ai.inputPlaceholder'),
    send: t('ai.send'),
    stop: t('ai.stop'),
    stopping: t('ai.stopping'),
    stopped: t('ai.stopped'),
    retry: t('ai.retry'),
    copy: t('ai.copy'),
    copied: t('ai.copied'),
    aiGenerated: t('ai.aiGenerated'),
    disclaimer: t('ai.disclaimer'),
    thinking: t('ai.thinking'),
    compress: t('ai.compress'),
    compressing: t('ai.compressing'),
    compressNone: t('ai.compressNone'),
    summaryTitle: t('ai.summaryTitle'),
    summaryView: t('ai.summaryView'),
    summaryHide: t('ai.summaryHide'),
    summaryClear: t('ai.summaryClear'),
    summaryCleared: t('ai.summaryCleared'),
    sources: t('ai.sources'),
    partial: t('ai.partial'),
    empty: t('ai.emptyMessages'),
    noticeTitle: t('ai.noticeTitle'),
    noticeBody: t('ai.noticeBody'),
    noticeOk: t('ai.noticeOk'),
    phaseConnecting: t('ai.phase.connecting'),
    phaseThinking: t('ai.phase.thinking'),
    phaseCompress: t('ai.phase.compress'),
  };
}

Page({
  data: {
    txt: {},
    sessionId: '',
    isNewSession: false,
    session: null,
    messages: [],
    input: '',
    streaming: false,
    statusText: '',
    errorText: '',
    loadError: '',
    resumeWaiting: false,
    summaryOpen: false,
    compressing: false,
    scrollTo: '',
    loaded: false,
  },

  onLoad(options) {
    this.loadSeq = 0;
    this.resumeTimer = null;
    this.resumeDeadline = 0;
    const sessionId = (options && options.sessionId) || '';
    if (sessionId && options && options.new === '1') markNewSession(sessionId);
    this.draftActive = false;
    this.draftSyncTimer = null;
    const draft = getDraft(sessionId);
    this.setData({
      sessionId,
      isNewSession: !!(options && options.new === '1') || isNewSession(sessionId),
      input: draft,
    });
    if (draft.trim()) this.scheduleDraftSync(true, true);
    if (!requireLogin()) return;
    this.refreshLang();
    this.maybeShowNotice();
    this.load();
  },

  onShow() {
    if (!requireLogin()) return;
    this.refreshLang();
    // 从后台/详情页返回时刷新历史；流式进行中不打断
    if (this.data.loaded && !this.data.streaming && !this.data.resumeWaiting) this.load();
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
  },

  maybeShowNotice() {
    try {
      if (wx.getStorageSync('aiNoticeSeen') === '1') return;
      wx.setStorageSync('aiNoticeSeen', '1');
    } catch (e) {
      return;
    }
    const txt = buildText();
    wx.showModal({
      title: txt.noticeTitle,
      content: txt.noticeBody,
      showCancel: false,
      confirmText: txt.noticeOk,
    });
  },

  async load() {
    if (!this.data.sessionId) return;
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    try {
      const res = await getMessages(this.data.sessionId);
      // 发送/更新的请求会让旧响应过期；流式期间也绝不覆盖本地消息。
      if (seq !== this.loadSeq || this.data.streaming) return;
      const messages = (res.messages || []).map((m, index) => ({
        key: `m-${m._id || m.seq || index}`,
        serverId: m._id || '',
        role: m.role,
        content: m.content || '',
        status: m.status || 'ok',
        refs: decorateRefs(m.refs),
        sources: m.sources || [],
        ts: m.createdAt || 0,
      }));
      const patch = {
        session: res.session,
        messages,
        loaded: true,
        loadError: '',
    resumeWaiting: false,
        summaryOpen: false,
      };
      if (messages.length) patch.scrollTo = `msg-${messages.length - 1}`;
      this.setData(patch);
      if (res.session && res.session.generating) this.startResumePolling();
      else this.stopResumePolling();
    } catch (e) {
      if (e && e.code === 'NOT_FOUND') {
        clearDraft(this.data.sessionId);
        clearNewSession(this.data.sessionId);
        wx.showToast({ title: t('err.NOT_FOUND'), icon: 'none' });
        setTimeout(() => wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/ai/index' }) }), 600);
        return;
      }
      this.setData({ loadError: t(keyForError(e)) });
    }
  },

  onRetryLoad() {
    this.setData({ loadError: '' });
    this.load();
  },

  startResumePolling() {
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeDeadline = Date.now() + 75000;
    if (!this.data.resumeWaiting) {
      this.setData({ resumeWaiting: true, statusText: this.data.txt.phaseThinking });
    }
    const sessionId = this.data.sessionId;
    this.resumeTimer = setTimeout(() => this.pollResume(sessionId), 1200);
  },

  stopResumePolling() {
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    this.resumeDeadline = 0;
    if (this.data.resumeWaiting) this.setData({ resumeWaiting: false, statusText: '' });
  },

  async pollResume(sessionId) {
    this.resumeTimer = null;
    if (!sessionId || sessionId !== this.data.sessionId || this.data.streaming) return;
    try {
      const res = await getMessages(sessionId);
      if (sessionId !== this.data.sessionId || this.data.streaming) return;
      const messages = res.messages || [];
      const last = messages[messages.length - 1];
      const finished = !!(res.session && !res.session.generating);
      if ((last && last.role === 'assistant') || finished || Date.now() > this.resumeDeadline) {
        this.stopResumePolling();
        this.load();
        return;
      }
      this.resumeTimer = setTimeout(() => this.pollResume(sessionId), 1500);
    } catch (e) {
      this.stopResumePolling();
    }
  },

  onInput(e) {
    const value = e.detail.value;
    this.setData({ input: value, errorText: '' });
    setDraft(this.data.sessionId, value);
    // 只同步「有没有草稿」这个布尔标记，不上传草稿正文；用于跨设备避免误删空会话。
    this.scheduleDraftSync(!!value.trim());
  },

  scheduleDraftSync(active, immediate) {
    if (this.draftSyncTimer) {
      clearTimeout(this.draftSyncTimer);
      this.draftSyncTimer = null;
    }
    const run = () => {
      this.draftSyncTimer = null;
      this.syncDraftActive(active);
    };
    if (immediate) run();
    else this.draftSyncTimer = setTimeout(run, 800);
  },

  syncDraftActive(active) {
    const sessionId = this.data.sessionId;
    if (!sessionId) return;
    if (this.draftActive === active) return;
    const previous = this.draftActive;
    this.draftActive = active;
    setDraftActive(sessionId, active).catch(() => {
      this.draftActive = previous;
    });
  },

  // 返回时：有输入保留草稿；新建且完全空的会话打删除标记（列表加载时隐藏并删除）。
  onUnload() {
    const sessionId = this.data.sessionId;
    if (!sessionId) return;
    if (this.data.streaming) {
      // 退出页面只断开 SSE，不调用 stop：服务端继续生成，回来通过 generating 轮询结果。
      this.finished = true;
      this.clearStopTimer();
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      this.streamHandle = null;
    }
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    if (this.draftSyncTimer) {
      clearTimeout(this.draftSyncTimer);
      this.draftSyncTimer = null;
    }
    // setData 极端情况下可能尚未反映到 this.data，回退读一次已落盘的草稿，避免误删刚输入的新会话。
    const input = this.data.input || getDraft(sessionId) || '';
    if (input.trim()) {
      setDraft(sessionId, input);
      this.syncDraftActive(true);
      return;
    }
    clearDraft(sessionId);
    if (this.data.isNewSession && !(this.data.messages || []).length) {
      clearNewSession(sessionId);
      markPendingDelete(sessionId);
      deleteSession(sessionId, { emptyOnly: true })
        .then((res) => {
          const result = res && res.result;
          if (result && result.deleted === false) {
            // 另一台设备仍持有草稿，保留会话；本地标记清掉，让它出现在列表里。
            clearPendingDelete(sessionId);
            clearNewSession(sessionId);
            return;
          }
          clearPendingDelete(sessionId);
        })
        .catch(() => {});
    } else if ((this.data.messages || []).length) {
      const messages = this.data.messages || [];
      const last = messages[messages.length - 1];
      // 首次发送在服务端落库前失败（限流/额度/401）：保留 aiNew 标记，
      // 列表加载时若服务端仍是 0 消息就会清掉，避免留下永久空会话。
      if (this.data.isNewSession && last && last.status === 'error' && !this.streamStarted) {
        return;
      }
      clearNewSession(sessionId);
    }
  },

  onSend() {
    if (this.data.streaming || this.data.resumeWaiting) return;
    const question = String(this.data.input || '').trim();
    if (!question) return;
    if (question.length > 300) {
      wx.showToast({ title: t('err.VALIDATION'), icon: 'none' });
      return;
    }
    clearDraft(this.data.sessionId);
    if (this.draftSyncTimer) {
      clearTimeout(this.draftSyncTimer);
      this.draftSyncTimer = null;
    }
    this.setData({ input: '' });
    this.syncDraftActive(false);
    this.doSend(question);
  },

  doSend(question, options) {
    if (this.data.streaming || this.data.resumeWaiting) return;
    this.stopResumePolling();
    this.loadSeq = (this.loadSeq || 0) + 1; // 使在途 load 响应过期
    this.streamStarted = false;
    const stamp = Date.now();
    const opts = options || {};
    const retryOf = opts.retryOf || '';
    let base = this.data.messages;
    if (retryOf || opts.reuseLocalUser) {
      // 重试：保留原 user 消息，只替换它之后的 assistant，避免本地/服务端重复。
      const index = typeof opts.userIndex === 'number' ? opts.userIndex : base.length - 1;
      base = base.slice(0, Math.max(0, index + 1));
    }
    const next = [];
    if (!retryOf && !opts.reuseLocalUser) {
      next.push({ key: `u-${stamp}`, role: 'user', content: question, status: 'ok', refs: [], sources: [], ts: stamp });
    }
    next.push({ key: `a-${stamp}`, role: 'assistant', content: '', status: 'streaming', refs: [], sources: [], ts: stamp });
    const messages = base.concat(next);
    this.finished = false;
    this.stoppedByUser = false;
    this.pending = '';
    this.setData({
      messages,
      streaming: true,
      statusText: this.data.txt.phaseConnecting,
      errorText: '',
      scrollTo: `msg-${messages.length - 1}`,
    });
    this.streamHandle = chatStream({
      sessionId: this.data.sessionId,
      question,
      retryOf,
      lang: getLang() === 'en' ? 'en' : 'zh',
      onEvent: (event, data) => this.onStreamEvent(event, data),
      onFinish: () => this.clearStopTimer(),
    });
  },

  onStreamEvent(event, data) {
    if (this.finished) return;
    if (event === 'status' || event === 'delta' || event === 'refs' || event === 'sources' || event === 'done' || event === 'stopped') {
      this.streamStarted = true;
      clearNewSession(this.data.sessionId);
    }
    if (event === 'status') {
      if (data && data.userMessageId) this.patchUserServerId(data.userMessageId);
      let text = '';
      if (data.phase === 'tool' && data.name) {
        const key = TOOL_KEYS[data.name];
        text = key ? t(key) : this.data.txt.thinking;
      } else if (data.phase === 'compress') {
        text = this.data.txt.phaseCompress;
      } else if (data.phase === 'thinking') {
        text = this.data.txt.phaseThinking;
      } else if (data.phase === 'start') {
        text = this.data.txt.phaseConnecting;
      }
      if (text && !this.stoppedByUser) this.setData({ statusText: text });
      return;
    }
    if (event === 'delta') {
      if (this.stoppedByUser) return;
      this.appendDelta((data && data.text) || '');
      return;
    }
    if (event === 'refs') {
      this.patchLast({ refs: decorateRefs(data && data.cats) });
      return;
    }
    if (event === 'sources') {
      this.patchLast({ sources: (data && data.items) || [] });
      return;
    }
    if (event === 'stopped') {
      this.finalize('stopped');
      return;
    }
    if (event === 'done') {
      this.finalize(this.stoppedByUser ? 'stopped' : 'ok', data);
      return;
    }
    if (event === 'error') {
      const err = data || {};
      this.finalize('error', { error: err });
      wx.showToast({
        title: t(err.msgKey || keyForError(err)),
        icon: 'none',
      });
    }
  },

  appendDelta(text) {
    if (!text) return;
    this.pending = (this.pending || '') + text;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flushDelta(), 80);
  },

  flushDelta() {
    this.flushTimer = null;
    const pending = this.pending || '';
    this.pending = '';
    if (!pending) return;
    const messages = this.data.messages.slice();
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    last.content = (last.content || '') + pending;
    this.setData({ messages, scrollTo: `msg-${messages.length - 1}` });
  },

  patchLast(patch) {
    const messages = this.data.messages.slice();
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    messages[messages.length - 1] = Object.assign({}, last, patch);
    this.setData({ messages });
  },

  finalize(status, extra) {
    if (this.finished) return;
    this.finished = true;
    this.clearStopTimer();
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
      this.flushDelta();
    }
    const messages = this.data.messages.slice();
    const last = messages[messages.length - 1];
    let errorText = '';
    if (extra && extra.error) {
      errorText = t(extra.error.msgKey || keyForError(extra.error));
    }
    if (!last || last.role !== 'assistant') {
      // 历史加载竞态等情况下最后一条不是 assistant：也必须退出流式态，否则输入框永久禁用。
      this.setData({ messages, streaming: false, statusText: '', errorText });
      return;
    }
    const patch = { status };
    if (extra && extra.error) {
      if (!last.content) patch.content = errorText;
      else patch.status = 'partial';
    }
    if (!last.content && status !== 'stopped') {
      patch.content = errorText || this.data.txt.partial;
    }
    if (extra && extra.messageId) patch.messageId = extra.messageId;
    messages[messages.length - 1] = Object.assign({}, last, patch);
    this.setData({ messages, streaming: false, statusText: '', errorText });
  },

  clearStopTimer() {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  },

  onStop() {
    if (!this.data.streaming) return;
    this.stoppedByUser = true;
    this.setData({ statusText: this.data.txt.stopping });
    if (this.streamHandle && this.streamHandle.stop) this.streamHandle.stop();
    this.clearStopTimer();
    this.stopTimer = setTimeout(() => {
      if (this.data.streaming) this.finalize('stopped');
    }, 3500);
  },

  async onCompress() {
    if (this.data.compressing || this.data.streaming) return;
    this.setData({ compressing: true });
    try {
      const res = await compress(this.data.sessionId, this.data.session && this.data.session.summaryVersion);
      const result = (res && res.result) || {};
      const n = result.compressed || 0;
      wx.showToast({
        title: n ? t('ai.compressDone', { n }) : this.data.txt.compressNone,
        icon: 'none',
      });
      const session = Object.assign({}, this.data.session, {
        summary: result.summary || (this.data.session && this.data.session.summary) || '',
        summaryVersion: result.summaryVersion,
      });
      this.setData({ session, summaryOpen: !!result.summary });
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    } finally {
      this.setData({ compressing: false });
    }
  },

  onToggleSummary() {
    this.setData({ summaryOpen: !this.data.summaryOpen });
  },

  onClearSummary() {
    wx.showModal({
      title: this.data.txt.summaryTitle,
      content: this.data.txt.summaryClear,
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await clearSummary(this.data.sessionId);
          const current = this.data.session || {};
          this.setData({
            session: Object.assign({}, current, {
              summary: '',
              summaryVersion: (current.summaryVersion || 0) + 1,
            }),
            summaryOpen: false,
          });
          wx.showToast({ title: this.data.txt.summaryCleared, icon: 'none' });
        } catch (e) {
          wx.showToast({ title: t(keyForError(e)), icon: 'none' });
        }
      },
    });
  },

  onCopy(e) {
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.messages[index];
    if (!item || !item.content) return;
    wx.setClipboardData({
      data: item.content,
      success: () => wx.showToast({ title: this.data.txt.copied, icon: 'none' }),
    });
  },

  onSourceCopy(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.setClipboardData({
      data: url,
      success: () => wx.showToast({ title: this.data.txt.copied, icon: 'none' }),
    });
  },

  onCatTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
  },

  onRetry() {
    if (this.data.streaming) return;
    const messages = this.data.messages;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        const message = messages[i];
        if (message.serverId) {
          // 服务端已落库的 user 消息：原地重生成，不重复写入。
          this.doSend(message.content, { retryOf: message.serverId, userIndex: i });
        } else {
          // 预流式失败，服务端没有 user 消息：复用本地气泡，按新问题发送一次。
          this.doSend(message.content, { reuseLocalUser: true, userIndex: i });
        }
        return;
      }
    }
  },

  patchUserServerId(serverId) {
    if (!serverId) return;
    const messages = this.data.messages.slice();
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') {
        if (messages[i].serverId === serverId) return;
        messages[i] = Object.assign({}, messages[i], { serverId });
        this.setData({ messages });
        return;
      }
    }
  },
});
