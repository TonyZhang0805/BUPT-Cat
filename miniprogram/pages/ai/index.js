const { t } = require('../../utils/i18n');
const { updateTabBar } = require('../../utils/tabbar');
const { requireLogin } = require('../../utils/auth-guard');
const { keyForError } = require('../../utils/errors');
const { listSessions, createSession, deleteSession } = require('../../utils/ai-api');
const { formatSessionTime, sessionTitle, sessionPreview } = require('../../utils/ai-format');
const { getDraft, isPendingDelete, clearPendingDelete, clearDraft, markNewSession, isNewSession, clearNewSession } = require('../../utils/ai-draft');

function buildText() {
  return {
    newSession: t('ai.newSession'),
    empty: t('ai.emptySessions'),
    emptyHint: t('ai.emptySessionsHint'),
    untitled: t('ai.untitledSession'),
    loading: t('common.loading'),
    retry: t('common.retry'),
    delete: t('ai.deleteSession'),
    deleteConfirm: t('ai.deleteConfirm'),
    draft: t('ai.draft'),
    disclaimer: t('ai.disclaimer'),
    noticeTitle: t('ai.noticeTitle'),
    noticeBody: t('ai.noticeBody'),
    noticeOk: t('ai.noticeOk'),
  };
}

Page({
  data: {
    txt: {},
    sessions: [],
    loading: true,
    error: '',
    creating: false,
  },

  onLoad() {
    this.loadSeq = 0;
    if (!requireLogin()) return;
    this.refreshLang();
  },

  onShow() {
    if (!requireLogin()) return;
    this.refreshLang();
    this.maybeShowNotice();
    this.load();
    updateTabBar();
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    updateTabBar();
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
    this.setData({ loading: !this.data.sessions.length, error: '' });
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    try {
      const raw = (await listSessions()) || [];
      if (seq !== this.loadSeq) return;
      const txt = buildText();
      // 新建后未输入/未发送就返回的会话：列表加载时先隐藏，再异步删除。
      const pending = [];
      raw.forEach((s) => {
        // 只清理由本机新建/标记删除的空会话，避免把另一台设备上正在输入、尚未同步草稿的会话删掉。
        if (!isPendingDelete(s._id) && !isNewSession(s._id)) return;
        // 另一台设备最近输入过草稿：只同步了布尔标记，不阻塞清理，也不能误删。
        const recentDraft = Number(s.draftAt || 0) > Date.now() - 24 * 3600 * 1000;
        const draft = getDraft(s._id).trim();
        const count = Number(s.messageCount || 0);
        if (recentDraft) {
          clearPendingDelete(s._id);
          clearNewSession(s._id);
          return;
        }
        if (count > 0 || draft) {
          clearPendingDelete(s._id); // 已经产生内容/草稿，保留
          if (count > 0) clearNewSession(s._id);
          return;
        }
        pending.push(s._id);
      });
      const pendingSet = new Set(pending);
      const sessions = raw.filter((s) => !pendingSet.has(s._id));
      pending.forEach((id) => {
        deleteSession(id, { emptyOnly: true })
          .then((res) => {
            const result = res && res.result;
            clearDraft(id);
            if (!result || result.deleted !== false) clearNewSession(id);
            clearPendingDelete(id);
          })
          .catch((e) => {
            // 已不存在也视为清理完成；其它失败保留标记，下次列表加载继续隐藏并重试。
            if (e && e.code === 'NOT_FOUND') {
              clearDraft(id);
              clearNewSession(id);
              clearPendingDelete(id);
            }
          });
      });
      this.setData({
        sessions: sessions.map((s) => {
          const draft = getDraft(s._id);
          return {
            id: s._id,
            title: sessionTitle(s, txt.untitled),
            preview: draft || sessionPreview(s),
            time: formatSessionTime(s.updatedAt),
            messageCount: s.messageCount || 0,
            countLabel: s.messageCount ? t('ai.messageCount', { n: s.messageCount }) : (draft ? txt.draft : ''),
          };
        }),
        loading: false,
        error: '',
      });
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.setData({ loading: false, error: t(keyForError(e)) });
    }
  },

  async onNew() {
    if (this.data.creating) return;
    this.setData({ creating: true });
    try {
      const session = await createSession();
      markNewSession(session._id);
      wx.navigateTo({ url: `/pages/ai-chat/index?sessionId=${encodeURIComponent(session._id)}&new=1` });
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    } finally {
      this.setData({ creating: false });
    }
  },

  onOpen(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/ai-chat/index?sessionId=${encodeURIComponent(id)}` });
  },

  onDeleteTap(e) {
    const id = e.currentTarget.dataset.id;
    const title = e.currentTarget.dataset.title || '';
    if (!id) return;
    const txt = buildText();
    wx.showModal({
      title: txt.delete,
      content: `${txt.deleteConfirm}${title ? `\n${title}` : ''}`,
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await deleteSession(id);
          clearDraft(id);
          clearNewSession(id);
          clearPendingDelete(id);
          wx.showToast({ title: t('ai.sessionDeleted'), icon: 'success' });
          this.load();
        } catch (err) {
          if (err && err.code === 'NOT_FOUND') {
            clearDraft(id);
            clearPendingDelete(id);
            clearNewSession(id);
            wx.showToast({ title: t('ai.sessionDeleted'), icon: 'none' });
            this.load();
            return;
          }
          wx.showToast({ title: t(keyForError(err)), icon: 'none' });
        }
      },
    });
  },

  onRetry() {
    this.load();
  },

  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
