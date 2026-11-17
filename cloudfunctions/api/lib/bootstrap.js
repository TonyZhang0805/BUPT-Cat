'use strict';

const { ApiError } = require('./respond');
const { ensureCollection } = require('./db-util');

// 全部集合。v2 新增 cat_favorites（收藏）与 cat_relations（猫际关系）。
const COLLECTIONS = ['users', 'cats', 'cat_likes', 'comments', 'config', 'cat_favorites', 'cat_relations'];

// v2 新增集合（owner 在「用户管理 → 配置」点「初始化新集合」时创建）
const V2_COLLECTIONS = ['cat_favorites', 'cat_relations'];

const DEFAULT_CONFIG = {
  ownerClaimed: false,
  ownerOpenid: null,
  photoReviewRequired: false,
  aiEnabled: false,
};

async function readConfigDoc(db) {
  try {
    const res = await db.collection('config').doc('app').get();
    return (res && res.data) || null;
  } catch (e) {
    return null;
  }
}

function isMissingDocError(e) {
  const msg = String((e && (e.errMsg || e.message)) || '');
  return /not exist|not found|does not exist|no document/i.test(msg);
}

// 严格读取 config/app：文档不存在返回 null；其它读取异常向上抛（fail-closed）。
// 任何「把读失败当成默认值」的写法都会造成安全问题：
// auth 里会变成「未认领 → 新用户成 owner」，photos 里会变成「直接通过审核」。
async function readConfigStrict(db) {
  try {
    const res = await db.collection('config').doc('app').get();
    return (res && res.data) || null;
  } catch (e) {
    if (isMissingDocError(e)) return null;
    throw e;
  }
}

// 公开开关：绝不返回 ownerOpenid
async function getConfig(db) {
  let doc = await readConfigDoc(db);
  if (!doc) {
    doc = { _id: 'app', ...DEFAULT_CONFIG };
    await db.collection('config').add({ data: doc });
  }
  return {
    ownerClaimed: !!doc.ownerClaimed,
    photoReviewRequired: !!doc.photoReviewRequired,
    aiEnabled: !!doc.aiEnabled,
  };
}

// 初始化集合：幂等；owner 产生后禁止再调用（批次 A 用完即从代码删除）
async function initCollections(db) {
  const cfg = await readConfigDoc(db);
  if (cfg && cfg.ownerClaimed) {
    throw new ApiError('FORBIDDEN', 'err.init.forbidden');
  }
  const created = [];
  const existed = [];
  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name);
      created.push(name);
    } catch (e) {
      existed.push(name);
    }
  }
  return { created, existed };
}

// v2：owner-only 幂等初始化集合（PRD §5.1 ensureCollections）。
// 只处理 v2 新增集合：老集合一定已存在，重复 createCollection 只会制造无谓错误。
// 忽略「已存在」错误；其它错误向上抛（不能把权限/网络错误静默吞掉）。
async function ensureCollections(db) {
  const created = [];
  const existed = [];
  for (const name of V2_COLLECTIONS) {
    // ensureCollection 返回 true=本次新建，false=已存在/环境不支持
    const isNew = await ensureCollection(db, name);
    (isNew ? created : existed).push(name);
  }
  return { created, existed };
}

module.exports = {
  COLLECTIONS,
  V2_COLLECTIONS,
  DEFAULT_CONFIG,
  getConfig,
  initCollections,
  ensureCollections,
  readConfigDoc,
  readConfigStrict,
  isMissingDocError,
};
