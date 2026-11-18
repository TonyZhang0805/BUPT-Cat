'use strict';

// 动态 i18n key 运行时冒烟（i18n 门禁硬化）：
// check-i18n 只能扫 t('字面量')；关系/性别/状态/筛选/品种/标签/错误码等 key 是
// 运行时拼出来的，这里把所有动态取值路径真跑一遍，确保没有缺 key。
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
global.wx = {
  getStorageSync: () => '',
  getAppBaseInfo: () => ({ language: 'zh_CN' }),
  getSystemInfoSync: () => ({ language: 'zh_CN' }),
  setStorageSync: () => {},
  getApp: () => ({ globalData: {} }),
};
global.getApp = () => ({ globalData: {} });
const i18n = require(path.join(ROOT, 'miniprogram/utils/i18n'));
const relations = require(path.join(ROOT, 'miniprogram/utils/relations'));
const tags = require(path.join(ROOT, 'miniprogram/utils/tags'));
const breeds = require(path.join(ROOT, 'miniprogram/utils/breeds'));
const filterPanel = require(path.join(ROOT, 'miniprogram/utils/filter-panel'));
const catList = require(path.join(ROOT, 'miniprogram/utils/cat-list'));
const errors = require(path.join(ROOT, 'miniprogram/utils/errors'));

function check(lang) {
  i18n.setLang(lang);
  i18n.resetMisses();
  relations.RELATION_TYPES.forEach((type) => {
    assert.equal(relations.relationLabel(type).startsWith('relation.'), false, `${lang} relation.${type} 缺文案`);
  });
  ['male', 'female', 'unknown', null].forEach((sex) => {
    relations.typeOptions(sex, null).forEach((opt) => {
      assert.equal(opt.label.startsWith('relation.'), false, `${lang} ${sex}/${opt.type} 缺文案`);
    });
  });
  tags.TAG_KEYS.forEach((key) => {
    assert.equal(tags.tagLabel(key).startsWith('tag.'), false, `${lang} tag.${key} 缺文案`);
  });
  filterPanel.buildFilterGroups({}).forEach((group) => {
    assert.equal(group.title.startsWith('filter.'), false, `${lang} ${group.key} 标题缺文案`);
  });
  ['all', 'xitucheng', 'shahe'].forEach((tab) => {
    const key = catList.emptyTextKey({ tab, search: '', filters: {}, emptyKey: 'list.empty' });
    assert.equal(i18n.t(key).startsWith('list.'), false, `${lang} 空态 ${key} 缺文案`);
  });
  Object.keys(errors.CODE_KEY).forEach((code) => {
    const key = errors.CODE_KEY[code];
    assert.equal(i18n.t(key).startsWith('err.'), false, `${lang} ${code} 缺文案`);
  });
  ['pending', 'approved', 'rejected'].forEach((status) => {
    assert.equal(i18n.t(`status.${status}`).startsWith('status.'), false, `${lang} status.${status} 缺文案`);
  });
  ['male', 'female', 'unknown'].forEach((sex) => {
    assert.equal(i18n.t(`cat.sex.${sex}`).startsWith('cat.sex.'), false, `${lang} cat.sex.${sex} 缺文案`);
  });
  assert.deepEqual(i18n.getMisses(), [], `${lang} 存在运行时缺 key`);
}

test('动态 i18n key：中文/英文下所有动态取值路径都有文案', () => {
  check('zh-Hans');
  check('en');
  i18n.setLang('zh-Hans');
});

test('品种/标签注册表每个 key 都能翻译', () => {
  ['zh-Hans', 'en'].forEach((lang) => {
    i18n.setLang(lang);
    i18n.resetMisses();
    breeds.BREED_KEYS.forEach((key) => {
      assert.equal(breeds.breedLabel(key).startsWith('breed.'), false, `${lang} ${key} 缺文案`);
    });
    breeds.filterGroups().forEach((group) => {
      assert.equal(String(group.label).startsWith('breed.'), false, `${lang} 品种大类缺文案`);
      group.options.forEach((option) => {
        assert.equal(String(option.label).startsWith('breed.'), false, `${lang} 品种选项缺文案`);
      });
    });
    assert.deepEqual(i18n.getMisses(), [], `${lang} 品种/标签存在缺 key`);
  });
  i18n.setLang('zh-Hans');
});
