'use strict';

// 云存储上传：成功/失败/超时归一（超时不能让页面永远停在「加载中」）。
const test = require('node:test');
const assert = require('node:assert');

const { uploadCloudFile } = require('../../../miniprogram/utils/upload');

function installWx(uploadImpl) {
  global.wx = {
    cloud: { uploadFile: uploadImpl },
  };
}

test('uploadCloudFile：成功时返回 fileID 结果', async () => {
  installWx(() => Promise.resolve({ fileID: 'cloud://env-1.bucket/cats/a.jpg' }));
  const out = await uploadCloudFile('/tmp/a.jpg', 'cats/a.jpg');
  assert.equal(out.fileID, 'cloud://env-1.bucket/cats/a.jpg');
});

test('uploadCloudFile：上传失败归一为 err.network', async () => {
  installWx(() => Promise.reject({ errMsg: 'uploadFile:fail' }));
  await assert.rejects(
    () => uploadCloudFile('/tmp/a.jpg', 'cats/a.jpg'),
    (e) => e.code === 'NETWORK' && e.msgKey === 'err.network'
  );
});

test('uploadCloudFile：上传超时报 err.photo.uploadTimeout（可重试提示）', async () => {
  installWx(() => new Promise(() => {}));
  await assert.rejects(
    () => uploadCloudFile('/tmp/a.jpg', 'cats/a.jpg', 20),
    (e) => e.code === 'NETWORK' && e.msgKey === 'err.photo.uploadTimeout'
  );
});

test('uploadCloudFile：返回体缺 fileID 也按超时/失败处理', async () => {
  installWx(() => Promise.resolve({}));
  await assert.rejects(
    () => uploadCloudFile('/tmp/a.jpg', 'cats/a.jpg'),
    (e) => e.msgKey === 'err.photo.uploadTimeout'
  );
});
