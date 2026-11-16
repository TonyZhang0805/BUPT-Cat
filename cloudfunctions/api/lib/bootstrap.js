'use strict';

const { ApiError } = require('./respond');

const COLLECTIONS = ['users', 'cats', 'cat_likes', 'comments', 'config'];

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

module.exports = { COLLECTIONS, DEFAULT_CONFIG, getConfig, initCollections, readConfigDoc };
