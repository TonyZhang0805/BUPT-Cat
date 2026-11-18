'use strict';

const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const { createRouter } = require('./lib/router');
const { requireUser } = require('./lib/auth');
const { getConfig } = require('./lib/bootstrap');
const auth = require('./handlers/auth');
const account = require('./handlers/account');
const cats = require('./handlers/cats');
const comments = require('./handlers/comments');
const seedHandlers = require('./handlers/seed');
const catsAdmin = require('./handlers/cats-admin');
const admin = require('./handlers/admin');
const photos = require('./handlers/photos');
const favorites = require('./handlers/favorites');
const stats = require('./handlers/stats');
const ai = require('./handlers/ai');
const maintenance = require('./handlers/maintenance');
const { ApiError } = require('./lib/respond');

// auth: true = 必须登录；'optional' = 带 token 就解析用户（用于字段裁剪）；false = 不解析
const ACTIONS = {
  ping: { auth: false, run: async () => ({ pong: true, serverTime: Date.now() }) },
  getConfig: { auth: false, run: async ({ db }) => getConfig(db) },

  login: { auth: false, run: auth.login },
  register: { auth: false, run: auth.register },
  loginByPassword: { auth: false, run: auth.loginByPassword },

  bindWechat: { auth: true, run: auth.bindWechat },
  setCredentials: { auth: true, run: account.setCredentials },
  changePassword: { auth: true, run: account.changePassword },
  deleteAccount: { auth: true, run: account.deleteAccount },
  setProfile: { auth: true, run: auth.setProfile },
  getMe: { auth: true, run: auth.getMe },
  logout: { auth: true, run: auth.logout },

  listCats: { auth: 'optional', run: cats.listCats },
  getCat: { auth: 'optional', run: cats.getCat },
  like: { auth: true, run: cats.like },
  unlike: { auth: true, run: cats.unlike },
  listCatOptions: { auth: 'optional', run: cats.listCatOptions },
  favorite: { auth: true, run: favorites.favorite },
  unfavorite: { auth: true, run: favorites.unfavorite },
  listFavorites: { auth: true, run: favorites.listFavorites },

  // v2 数据看板 / AI 快照：公开只读（看板无需登录，PRD §3.6）
  getStats: { auth: false, run: stats.getStats },
  getAiSnapshot: { auth: false, run: ai.getAiSnapshot },

  // owner 维护：幂等创建缺失集合（PRD §5.1 / §7）
  ensureCollections: { auth: true, run: maintenance.ensureCollections },
  backfillPhotoMonths: { auth: true, run: maintenance.backfillPhotoMonths },
  reconcileLikes: { auth: true, run: maintenance.reconcileLikes },
  reconcileFavorites: { auth: true, run: maintenance.reconcileFavorites },
  cleanupDeletedCatComments: { auth: true, run: maintenance.cleanupDeletedCatComments },

  listComments: { auth: 'optional', run: comments.listComments },
  addComment: { auth: true, run: comments.addComment },
  deleteComment: { auth: true, run: comments.deleteComment },
  muteUser: { auth: true, run: comments.muteUser },

  submitCat: { auth: true, run: catsAdmin.submitCat },
  updateCat: { auth: true, run: catsAdmin.updateCat },
  deleteCat: { auth: true, run: catsAdmin.deleteCat },
  listPending: { auth: true, run: catsAdmin.listPending },
  countPending: { auth: true, run: catsAdmin.countPending },
  approve: { auth: true, run: catsAdmin.approve },
  reject: { auth: true, run: catsAdmin.reject },
  approvePhoto: { auth: true, run: catsAdmin.approvePhoto },
  rejectPhoto: { auth: true, run: catsAdmin.rejectPhoto },
  getPhotoReview: { auth: true, run: catsAdmin.getPhotoReview },
  reviewPhotos: { auth: true, run: catsAdmin.reviewPhotos },
  listMySubmissions: { auth: true, run: catsAdmin.listMySubmissions },
  getMySubmission: { auth: true, run: catsAdmin.getMySubmission },
  getMyPhotoSubmission: { auth: true, run: catsAdmin.getMyPhotoSubmission },
  updateMySubmission: { auth: true, run: catsAdmin.updateMySubmission },
  deleteMySubmission: { auth: true, run: catsAdmin.deleteMySubmission },
  replaceMyPendingPhoto: { auth: true, run: catsAdmin.replaceMyPendingPhoto },

  uploadPhoto: { auth: true, run: photos.uploadPhoto },
  setCover: { auth: true, run: photos.setCover },
  deletePhoto: { auth: true, run: photos.deletePhoto },
  deletePhotos: { auth: true, run: photos.deletePhotos },

  aiAsk: {
    auth: 'optional',
    run: async () => {
      throw new ApiError('AI_NOT_CONFIGURED', 'err.AI_NOT_CONFIGURED');
    },
  },

  listUsers: { auth: true, run: admin.listUsers },
  setRole: { auth: true, run: admin.setRole },
  transferOwner: { auth: true, run: admin.transferOwner },
  updateConfig: { auth: true, run: admin.updateConfig },
  updateContact: { auth: true, run: admin.updateContact },

  seed: { auth: true, run: seedHandlers.seed },
  reset: { auth: true, run: seedHandlers.reset },
};

const handlers = {};
for (const action of Object.keys(ACTIONS)) {
  const def = ACTIONS[action];
  handlers[action] = async (event) => {
    const ctx = {
      db,
      cloud,
      event: event || {},
      payload: (event && event.payload) || {},
      user: null,
    };
    if (def.auth === true) {
      ctx.user = await requireUser(db, ctx.event.token);
    } else if (def.auth === 'optional') {
      try {
        ctx.user = await requireUser(db, ctx.event.token);
      } catch (e) {
        if (e.code !== 'UNAUTHORIZED') throw e;
        ctx.user = null;
      }
    }
    return def.run(ctx);
  };
}

exports.main = async (event) => createRouter(handlers)(event);
