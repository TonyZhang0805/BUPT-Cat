// AI 聊天草稿与「新建空会话待删除」标记（本地 storage，按 sessionId 隔离）。
// 草稿在离开页面时保留；空的新会话离开时打标记，列表加载时隐藏并删除。
const DRAFT_PREFIX = 'aiDraft:';
const DELETE_PREFIX = 'aiDelete:';
const NEW_PREFIX = 'aiNew:';

function draftKey(sessionId) {
  return sessionId ? `${DRAFT_PREFIX}${sessionId}` : '';
}

function deleteKey(sessionId) {
  return sessionId ? `${DELETE_PREFIX}${sessionId}` : '';
}

function newKey(sessionId) {
  return sessionId ? `${NEW_PREFIX}${sessionId}` : '';
}

function markNewSession(sessionId) {
  const key = newKey(sessionId);
  if (!key) return;
  try {
    wx.setStorageSync(key, '1');
  } catch (e) {
    /* ignore */
  }
}

function isNewSession(sessionId) {
  const key = newKey(sessionId);
  if (!key) return false;
  try {
    return wx.getStorageSync(key) === '1';
  } catch (e) {
    return false;
  }
}

function clearNewSession(sessionId) {
  const key = newKey(sessionId);
  if (!key) return;
  try {
    wx.removeStorageSync(key);
  } catch (e) {
    /* ignore */
  }
}

function getDraft(sessionId) {
  const key = draftKey(sessionId);
  if (!key) return '';
  try {
    const value = wx.getStorageSync(key);
    return typeof value === 'string' ? value : '';
  } catch (e) {
    return '';
  }
}

function setDraft(sessionId, value) {
  const key = draftKey(sessionId);
  if (!key) return;
  try {
    if (typeof value === 'string' && value.trim()) wx.setStorageSync(key, value);
    else wx.removeStorageSync(key);
  } catch (e) {
    /* storage 不可用只影响草稿，不影响聊天 */
  }
}

function clearDraft(sessionId) {
  setDraft(sessionId, '');
}

function markPendingDelete(sessionId) {
  const key = deleteKey(sessionId);
  if (!key) return;
  try {
    wx.setStorageSync(key, '1');
  } catch (e) {
    /* ignore */
  }
}

function isPendingDelete(sessionId) {
  const key = deleteKey(sessionId);
  if (!key) return false;
  try {
    return wx.getStorageSync(key) === '1';
  } catch (e) {
    return false;
  }
}

function clearPendingDelete(sessionId) {
  const key = deleteKey(sessionId);
  if (!key) return;
  try {
    wx.removeStorageSync(key);
  } catch (e) {
    /* ignore */
  }
}

function clearAllAiStorage() {
  try {
    const keys = (wx.getStorageInfoSync().keys || []).slice();
    for (const key of keys) {
      if (key.indexOf(DRAFT_PREFIX) === 0 || key.indexOf(DELETE_PREFIX) === 0 || key.indexOf(NEW_PREFIX) === 0) {
        wx.removeStorageSync(key);
      }
    }
  } catch (e) {
    /* ignore */
  }
}

module.exports = {
  getDraft,
  setDraft,
  clearDraft,
  markNewSession,
  isNewSession,
  clearNewSession,
  markPendingDelete,
  isPendingDelete,
  clearPendingDelete,
  clearAllAiStorage,
};
