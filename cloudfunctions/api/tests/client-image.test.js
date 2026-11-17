'use strict';

// 客户端照片压缩（提速核心）：逐级压缩命中目标体积 + 压缩 API 异常时不挂起。
const test = require('node:test');
const assert = require('node:assert');

const { preparePhoto, submitPhotoOptions } = require('../../../miniprogram/utils/image');

const KB = 1024;

// 可编程的假 wx：sizes 记录每个路径的体积，compress 产出新路径并登记体积
function installWx(options) {
  const opts = options || {};
  const sizes = Object.assign({}, opts.sizes || {});
  const widths = Object.assign({}, opts.widths || {});
  const calls = { compress: 0, fileInfo: 0, imageInfo: 0, widths: [] };
  const compressPlan = opts.compressPlan || {};
  global.wx = {
    getFileSystemManager: () => ({
      getFileInfo: ({ filePath, success }) => {
        calls.fileInfo += 1;
        if (opts.hangFileInfo) return;
        success({ size: sizes[filePath] === undefined ? 0 : sizes[filePath] });
      },
    }),
    getImageInfo: ({ src, success }) => {
      calls.imageInfo += 1;
      success({ width: widths[src] === undefined ? 1000 : widths[src] });
    },
    compressImage: ({ src, quality, compressedWidth, success, fail }) => {
      calls.compress += 1;
      calls.widths.push(compressedWidth || 0);
      if (opts.hangCompress) return;
      if (opts.compressEnabled === false) {
        if (fail) fail({ errMsg: 'compressImage:fail' });
        return;
      }
      const path = `compressed_${quality}_${compressedWidth || 'orig'}.jpg`;
      const plan = compressPlan[quality] || {};
      sizes[path] = plan.size === undefined ? 200 * KB : plan.size;
      success({ tempFilePath: path });
    },
  };
  return { sizes, calls };
}

test('preparePhoto：小图（≤ 目标体积）直接复用原图，不压缩', async () => {
  const { calls } = installWx({ sizes: { '/small.jpg': 100 * KB } });
  const out = await preparePhoto({ tempFilePath: '/small.jpg', size: 100 * KB }, submitPhotoOptions());
  assert.equal(out.tempFilePath, '/small.jpg');
  assert.equal(out.compressed, false);
  assert.equal(calls.compress, 0);
});

test('preparePhoto：大图逐级压缩，命中目标体积即停，返回压缩后路径', async () => {
  const { calls } = installWx({
    compressPlan: {
      80: { size: 1600 * KB }, // 第一档反而更大 → 拒绝接受
      60: { size: 500 * KB },
      45: { size: 240 * KB }, // ≤ submit 目标 250KB → 命中
    },
  });
  const out = await preparePhoto({ tempFilePath: '/big.jpg', size: 1500 * KB }, submitPhotoOptions());
  assert.equal(out.compressed, true);
  assert.equal(out.tempFilePath, 'compressed_45_orig.jpg');
  assert.equal(out.size, 240 * KB);
  assert.equal(calls.compress, 3);
});

test('preparePhoto：压缩 API 不可用时原图在硬上限内放行，超上限报 PHOTO_TOO_LARGE', async () => {
  installWx({ compressEnabled: false, sizes: { '/mid.jpg': 700 * KB } });
  const ok = await preparePhoto({ tempFilePath: '/mid.jpg', size: 700 * KB }, submitPhotoOptions());
  assert.equal(ok.compressed, false);
  assert.equal(ok.tempFilePath, '/mid.jpg');

  installWx({ compressEnabled: false, sizes: { '/huge.jpg': 900 * KB } });
  await assert.rejects(
    () => preparePhoto({ tempFilePath: '/huge.jpg', size: 900 * KB }, submitPhotoOptions()),
    (e) => e.code === 'PHOTO_TOO_LARGE' && e.msgKey === 'err.photo.tooLarge'
  );
});

test('preparePhoto：压缩产物体积量不到时不按原图体积误判过大', async () => {
  const MB = 1024 * KB;
  installWx({ sizes: { '/big.jpg': 2 * MB }, compressPlan: { 80: { size: 0 } } });
  const out = await preparePhoto({ tempFilePath: '/big.jpg', size: 2 * MB }, submitPhotoOptions());
  assert.equal(out.compressed, true, '量不到体积时应接受压缩结果，交给服务端 5MB 兜底');
});

test('preparePhoto：compressImage 一直不回调时会超时兜底，不会让提交永远停在加载中', async () => {
  installWx({ hangCompress: true, sizes: { '/hang.jpg': 700 * KB } });
  const started = Date.now();
  const out = await preparePhoto(
    { tempFilePath: '/hang.jpg', size: 700 * KB },
    { ...submitPhotoOptions(), compressTimeoutMs: 30, infoTimeoutMs: 30 }
  );
  const elapsed = Date.now() - started;
  assert.equal(out.tempFilePath, '/hang.jpg', '压缩回调不返回时退回原图');
  assert.equal(out.compressed, false);
  assert.ok(elapsed < 2000, `不应长时间挂起（实际 ${elapsed}ms）`);
});

test('preparePhoto：提交单张照片长边上限 1280，批量上传上限 1600', async () => {
  const submitEnv = installWx({ widths: { '/p.jpg': 3000 }, compressPlan: { 80: { size: 100 * KB } } });
  await preparePhoto(
    { tempFilePath: '/p.jpg', size: 500 * KB },
    submitPhotoOptions()
  );
  assert.equal(submitEnv.calls.widths[0], 1280, '提交单张首档就应压到 1280');

  const galleryEnv = installWx({ widths: { '/p.jpg': 3000 }, compressPlan: { 80: { size: 100 * KB } } });
  await preparePhoto({ tempFilePath: '/p.jpg', size: 500 * KB }, { ...submitPhotoOptions(), maxWidth: 1600, targetBytes: 350 * KB });
  assert.equal(galleryEnv.calls.widths[0], 1600);
});

test('preparePhoto：getFileInfo 卡住时也能完成（未知体积不阻塞）', async () => {
  installWx({ hangFileInfo: true, sizes: {} });
  const started = Date.now();
  const out = await preparePhoto(
    { tempFilePath: '/x.jpg', size: 300 * KB },
    { ...submitPhotoOptions(), infoTimeoutMs: 20, compressTimeoutMs: 20 }
  );
  assert.ok(Date.now() - started < 2000);
  assert.equal(out.compressed, true, '有压缩结果就先用压缩图');
  assert.ok(out.tempFilePath.startsWith('compressed_'), '体积量不到时也不能卡住');
});
