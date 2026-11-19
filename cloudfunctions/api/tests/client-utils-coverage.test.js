'use strict';

// 客户端 utils 边界补测（复查发现 cats/errors/breeds 无任何单测）：
// 封面回退、错误 key 映射、品种 picker 往返/非法输入。
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
global.wx = {
  getStorageSync: () => '',
  getAppBaseInfo: () => ({ language: 'zh_CN' }),
  getSystemInfoSync: () => ({ language: 'zh_CN' }),
  setStorageSync: () => {},
};
global.getApp = () => ({ globalData: { lang: 'zh-Hans' } });

const cats = require(path.join(ROOT, 'miniprogram/utils/cats'));
const errors = require(path.join(ROOT, 'miniprogram/utils/errors'));
const breeds = require(path.join(ROOT, 'miniprogram/utils/breeds'));

function photo(photoId, extra) {
  return Object.assign({ photoId, fileId: `cloud://x/${photoId}.jpg`, status: 'approved', createdAt: 1 }, extra || {});
}

test('cats.resolveCoverPhoto：只取已通过照片；cover 无效时回退最早一张', () => {
  const cat = {
    coverPhotoId: 'pending',
    photos: [photo('pending', { status: 'pending', createdAt: 0 }), photo('b', { createdAt: 2 }), photo('a', { createdAt: 1 })],
  };
  assert.equal(cats.resolveCoverPhoto(cat).photoId, 'a', 'cover 指向待审照片时回退最早已通过照片');
  assert.equal(cats.resolveCoverPhoto({ photos: [] }), null);
  assert.equal(cats.resolveCoverPhoto({ photos: [photo('p')], coverPhotoId: 'p' }).photoId, 'p');
  assert.equal(cats.resolveCoverFileId(cat), 'cloud://x/a.jpg');
});

test('cats.approvedPhotos / displayNickname：过滤非 approved；默认昵称翻译', () => {
  assert.deepEqual(
    cats.approvedPhotos({ photos: [photo('a'), photo('b', { status: 'pending' }),
      { fileId: 'no-photo-id', status: 'approved' }] }),
    [{ photoId: 'a', fileId: 'cloud://x/a.jpg', status: 'approved', createdAt: 1 },
      { fileId: 'no-photo-id', status: 'approved' }]
  );
  assert.equal(cats.displayNickname('铲屎官_3966'), '铲屎官_3966');
  assert.equal(cats.displayNickname('普通昵称'), '普通昵称');
  assert.equal(cats.displayNickname(''), null);
});

test('errors：code/msgKey 回退链正确', () => {
  assert.equal(errors.keyForError({ msgKey: 'err.photo.tooLarge' }), 'err.photo.tooLarge');
  assert.equal(errors.keyForError({ code: 'FORBIDDEN' }), 'err.FORBIDDEN');
  assert.equal(errors.keyForError({}), 'err.network');
  assert.equal(errors.keyForResult({ msgKey: 'err.cat.notFound' }), 'err.cat.notFound');
  assert.equal(errors.keyForResult({ code: 'CONFLICT' }), 'err.CONFLICT');
  assert.equal(errors.keyForResult({ code: 'INTERNAL' }), 'err.INTERNAL');
  assert.equal(errors.keyForCode('AI_RATE_LIMIT'), 'err.ai.rateLimit');
  assert.equal(errors.keyForCode('AI_DAILY_LIMIT'), 'err.ai.dailyLimit');
  assert.equal(errors.keyForCode('AI_BUSY'), 'err.ai.busy');
  // 服务端用旧 msgKey 兼容旧客户端；新客户端按 code 显示更精确文案。
  assert.equal(errors.keyForError({ code: 'AI_DAILY_LIMIT', msgKey: 'err.ai.quota' }), 'err.ai.dailyLimit');
  assert.equal(errors.keyForError({ code: 'AI_BUSY', msgKey: 'err.ai.rateLimit' }), 'err.ai.busy');
  assert.equal(errors.keyForCode('UNKNOWN_CODE'), 'err.VALIDATION');
});

test('breeds：picker 往返、越界回退、筛选分组覆盖全部品种', () => {
  breeds.BREED_KEYS.forEach((key) => {
    const [groupIndex, keyIndex] = breeds.pickerValueOf(key);
    assert.equal(breeds.keyFromPicker(groupIndex, keyIndex), key, `${key} 往返失败`);
  });
  assert.equal(breeds.isValidBreed('not-a-breed'), false);
  assert.equal(breeds.keyFromPicker(999, 999), null, '越界应返回 null');
  const groups = breeds.filterGroups();
  assert.ok(groups.length >= 1);
  const optionCount = groups.reduce((n, group) => n + group.options.length, 0);
  // 筛选面板比注册表多一个「未知/null」选项（sentinel 由 utils/filter.js 解释）
  assert.equal(optionCount, breeds.BREED_KEYS.length + 1, '筛选分组应覆盖全部品种 + 未知项');
});
