'use strict';

// 云存储上传：统一加超时兜底 + 错误归一。
// 之前直接用 wx.cloud.uploadFile：个别网络/模拟器环境下回调迟迟不返回，
// 页面会一直停在「加载中」，用户只能退出。这里超时后返回可重试的错误提示。
const { withTimeout } = require('./async');

const UPLOAD_TIMEOUT_MS = 45 * 1000;

function timeoutError() {
  const err = new Error('upload timeout');
  err.code = 'NETWORK';
  err.msgKey = 'err.photo.uploadTimeout';
  return err;
}

// 返回 Promise<{ fileID }>；超时/失败抛错，msgKey 可由 keyForError 直接翻译。
async function uploadCloudFile(filePath, cloudPath, timeoutMs) {
  if (!filePath || !cloudPath) {
    const err = new Error('invalid upload');
    err.code = 'VALIDATION';
    err.msgKey = 'err.photo.invalidFileId';
    throw err;
  }
  const task = wx.cloud.uploadFile({ cloudPath, filePath });
  let res = null;
  try {
    res = await withTimeout(task, timeoutMs || UPLOAD_TIMEOUT_MS);
  } catch (e) {
    if (e && e.code === 'TIMEOUT') throw timeoutError();
    if (e && e.msgKey) throw e;
    const err = new Error('upload failed');
    err.code = 'NETWORK';
    err.msgKey = 'err.network';
    err.cause = e;
    throw err;
  }
  if (!res || !res.fileID) throw timeoutError();
  return res;
}

module.exports = { uploadCloudFile, UPLOAD_TIMEOUT_MS };
