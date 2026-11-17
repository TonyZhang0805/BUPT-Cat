'use strict';

// 选图后把图片压到「手机屏够看 + 省流量 + 上传快」的目标体积。
//
// 策略（owner 2026-11-17 二次优化：上传体积直接决定「重新提交」等待时间）：
//   - 批量上传（照片墙）：长边 ≤1600、目标 ~350KB、硬上限 800KB
//   - 提交猫时的单张照片（便于审核）：长边 ≤1280、目标 ~250KB、硬上限 700KB
//   - 逐级压缩：质量 80/60/45/35 + 长边 1600/1280/1024/800，命中目标即停；
//     真实照片一般 1~2 档就够，极端大图最多 4 档（每档 ~100-200ms）
//   - wx.compressImage / getImageInfo / getFileInfo 全部加超时兜底：
//     个别机型或模拟器不回调时不会让页面永远停在「加载中」
//   - 压缩 API 不可用/失败：原图在硬上限内直接放行，超过硬上限则提示换图
//
// 说明：wx.chooseMedia 的 sizeType: ['compressed'] 只是"微信压缩图"，不可控（安卓有压缩失效的机型），
// 所以这里再用 wx.compressImage 兜一层，保证上传体积可控。

const { withTimeout } = require('./async');

const KB = 1024;

const TARGET_BYTES = 350 * KB; // 批量上传单张首选目标
const SECOND_BYTES = 800 * KB; // 兼容旧导出：批量上传可接受上限
const HARD_MAX_BYTES = 800 * KB; // 批量上传单张硬上限
const SUBMIT_TARGET_BYTES = 250 * KB; // 单张提交照片首选目标
const SUBMIT_HARD_MAX_BYTES = 700 * KB; // 单张提交照片硬上限
const MAX_BYTES = 5 * 1024 * KB; // 最终硬上限（与云函数 MAX_PHOTO_BYTES 保持一致）
const MAX_WIDTH = 1600;
const SUBMIT_MAX_WIDTH = 1280;
const COMPRESS_TIMEOUT_MS = 4000;
const INFO_TIMEOUT_MS = 1500;

// 逐级压缩方案：真实照片 1~2 档即可命中目标；噪声图等极端情况最多 4 档。
const COMPRESS_STEPS = [
  { quality: 80, maxWidth: 1600 },
  { quality: 60, maxWidth: 1280 },
  { quality: 45, maxWidth: 1024 },
  { quality: 35, maxWidth: 800 },
];

function galleryPhotoOptions() {
  return {
    targetBytes: TARGET_BYTES,
    hardMaxBytes: HARD_MAX_BYTES,
    maxWidth: MAX_WIDTH,
    steps: COMPRESS_STEPS,
  };
}

function submitPhotoOptions() {
  return {
    targetBytes: SUBMIT_TARGET_BYTES,
    hardMaxBytes: SUBMIT_HARD_MAX_BYTES,
    maxWidth: SUBMIT_MAX_WIDTH,
    steps: COMPRESS_STEPS,
  };
}

function getFileSize(filePath, infoTimeoutMs) {
  const task = new Promise((resolve) => {
    try {
      wx.getFileSystemManager().getFileInfo({
        filePath,
        success: (res) => resolve(res.size || 0),
        fail: () => resolve(0),
      });
    } catch (e) {
      resolve(0);
    }
  });
  return withTimeout(task, infoTimeoutMs || INFO_TIMEOUT_MS, 0);
}

function getImageWidth(filePath, infoTimeoutMs) {
  const task = new Promise((resolve) => {
    wx.getImageInfo({
      src: filePath,
      success: (res) => resolve(res.width || 0),
      fail: () => resolve(0),
    });
  });
  return withTimeout(task, infoTimeoutMs || INFO_TIMEOUT_MS, 0);
}

function compressOnce(filePath, quality, maxWidth, timeoutMs) {
  if (typeof wx.compressImage !== 'function') return Promise.resolve('');
  return getImageWidth(filePath, timeoutMs).then((width) => {
    const params = { src: filePath, quality };
    const limit = Number(maxWidth) || MAX_WIDTH;
    if (width > limit) params.compressedWidth = limit;
    const task = new Promise((resolve) => {
      try {
        wx.compressImage({
          ...params,
          success: (res) => resolve(res.tempFilePath || ''),
          fail: () => resolve(''),
        });
      } catch (e) {
        resolve('');
      }
    });
    return withTimeout(task, timeoutMs || COMPRESS_TIMEOUT_MS, '');
  });
}

function tooLargeError() {
  const err = new Error('photo too large');
  err.code = 'PHOTO_TOO_LARGE';
  // 页面用 keyForError 取文案；缺 msgKey 时会被当成 err.validation 显示「输入有误」
  err.msgKey = 'err.photo.tooLarge';
  return err;
}

// 入参：wx.chooseMedia 返回的 tempFiles[0]（含 tempFilePath / size）
// options：{ targetBytes, hardMaxBytes, maxWidth, steps }，缺省按批量上传处理
// 返回：Promise<{ tempFilePath, size, compressed }>
async function preparePhoto(file, options) {
  const opts = options || {};
  const targetBytes = opts.targetBytes || TARGET_BYTES;
  const hardMaxBytes = opts.hardMaxBytes || HARD_MAX_BYTES;
  const steps = opts.steps || COMPRESS_STEPS;
  // 单张提交照片整体长边上限更小（1280）：逐级方案里的宽度也要跟着收
  const maxWidthCap = opts.maxWidth || MAX_WIDTH;
  const compressTimeoutMs = opts.compressTimeoutMs || COMPRESS_TIMEOUT_MS;
  const infoTimeoutMs = opts.infoTimeoutMs || INFO_TIMEOUT_MS;
  const originalPath = file && file.tempFilePath;
  if (!originalPath) throw tooLargeError();

  let originalSize = (file && file.size) || 0;
  if (!originalSize) originalSize = await getFileSize(originalPath, infoTimeoutMs);
  // 已经够小：跳过压缩（多数 chooseMedia 压缩图走这里）
  if (originalSize && originalSize <= targetBytes) {
    return { tempFilePath: originalPath, size: originalSize, compressed: false };
  }

  let best = null;
  let sourcePath = originalPath;
  let sourceSize = originalSize;
  for (const step of steps) {
    if (sourceSize && sourceSize <= targetBytes) break;
    const out = await compressOnce(
      sourcePath,
      step.quality,
      Math.min(step.maxWidth, maxWidthCap),
      compressTimeoutMs
    );
    if (!out) break; // 压缩 API 不可用/失败/超时：保留当前结果
    const outSize = await getFileSize(out, infoTimeoutMs);
    // 没量到体积时按"有压缩"接受；量到了则只接受确实变小的结果
    if (outSize && outSize >= sourceSize) continue;
    // sizeKnown=false 表示只是没量到压缩产物体积，不能用原始体积去撞硬上限
    best = { tempFilePath: out, size: outSize || sourceSize, sizeKnown: !!outSize };
    sourcePath = out;
    sourceSize = outSize || sourceSize;
  }

  if (!best) {
    // 一档都没压成功：原图在硬上限内就放行，否则报太大
    if (originalSize && originalSize <= hardMaxBytes) {
      return { tempFilePath: originalPath, size: originalSize, compressed: false };
    }
    throw tooLargeError();
  }
  if (best.sizeKnown && best.size > hardMaxBytes) throw tooLargeError();
  return { tempFilePath: best.tempFilePath, size: best.size, compressed: true };
}

module.exports = {
  preparePhoto,
  submitPhotoOptions,
  galleryPhotoOptions,
  TARGET_BYTES,
  SECOND_BYTES,
  HARD_MAX_BYTES,
  SUBMIT_TARGET_BYTES,
  SUBMIT_HARD_MAX_BYTES,
  MAX_BYTES,
  MAX_WIDTH,
  SUBMIT_MAX_WIDTH,
};
