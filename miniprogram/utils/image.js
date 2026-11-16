// 选图后把图片压到「手机屏够看 + 省流量」的目标体积。
//
// 策略（owner 2026-11-17 拍板）：
//   - 目标：长边 1600px / 质量 80，压到 ~400KB 以内（列表封面、详情大图在手机上都够清晰）
//   - 质量 80 仍 > 800KB → 再压到质量 60
//   - 仍 > 5MB → 判定为过大，提示换图/裁剪（极少数超长截图）
//   - 压缩 API 不可用或失败（个别安卓机型/Png）→ 原图 ≤ 5MB 也放行，不让用户卡死
//
// 说明：wx.chooseMedia 的 sizeType: ['compressed'] 只是"微信压缩图"，不可控（安卓有压缩失效的机型），
// 所以这里再用 wx.compressImage 兜一层，保证上传体积可控。

const TARGET_BYTES = 400 * 1024; // 首选目标
const SECOND_BYTES = 800 * 1024; // 质量 60 后的可接受上限
const MAX_BYTES = 5 * 1024 * 1024; // 最终硬上限（与云函数 MAX_PHOTO_BYTES 保持一致）
const MAX_WIDTH = 1600;

function getFileSize(filePath) {
  return new Promise((resolve) => {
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
}

function getImageWidth(filePath) {
  return new Promise((resolve) => {
    wx.getImageInfo({
      src: filePath,
      success: (res) => resolve(res.width || 0),
      fail: () => resolve(0),
    });
  });
}

function compressOnce(filePath, quality) {
  return new Promise((resolve) => {
    if (typeof wx.compressImage !== 'function') {
      resolve('');
      return;
    }
    getImageWidth(filePath).then((width) => {
      const params = { src: filePath, quality };
      if (width > MAX_WIDTH) params.compressedWidth = MAX_WIDTH;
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
  });
}

function tooLargeError() {
  const err = new Error('photo too large');
  err.code = 'PHOTO_TOO_LARGE';
  return err;
}

// 入参：wx.chooseMedia 返回的 tempFiles[0]（含 tempFilePath / size）
// 返回：Promise<{ tempFilePath, size, compressed }>
async function preparePhoto(file) {
  const originalPath = file && file.tempFilePath;
  const originalSize = (file && file.size) || 0;
  if (!originalPath) throw tooLargeError();
  if (originalSize && originalSize <= TARGET_BYTES) {
    return { tempFilePath: originalPath, size: originalSize, compressed: false };
  }

  let path = originalPath;
  let size = originalSize;
  let compressed = false;

  // 第一档：质量 80（长边压到 1600）
  const once = await compressOnce(path, 80);
  if (once) {
    const onceSize = await getFileSize(once);
    if (!onceSize || onceSize <= SECOND_BYTES) {
      path = once;
      size = onceSize || originalSize;
      compressed = true;
      if (size <= TARGET_BYTES) return { tempFilePath: path, size, compressed };
    } else {
      // 第一档还是偏大，继续用它的结果做第二档
      path = once;
      size = onceSize;
      compressed = true;
    }
  }

  // 第二档：质量 60
  if (size > SECOND_BYTES) {
    const twice = await compressOnce(path, 60);
    if (twice) {
      const twiceSize = await getFileSize(twice);
      if (!twiceSize || twiceSize < size) {
        path = twice;
        size = twiceSize || size;
        compressed = true;
      }
    }
  }

  if (size > MAX_BYTES) throw tooLargeError();
  return { tempFilePath: path, size, compressed };
}

module.exports = { preparePhoto, TARGET_BYTES, SECOND_BYTES, MAX_BYTES, MAX_WIDTH };
