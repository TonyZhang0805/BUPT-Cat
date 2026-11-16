'use strict';

const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const { createRouter } = require('./lib/router');
const { requireUser } = require('./lib/auth');
const { getConfig, initCollections } = require('./lib/bootstrap');
const auth = require('./handlers/auth');

// auth: true 的 action 先解析 token → user，再进 handler
const ACTIONS = {
  ping: { auth: false, run: async () => ({ pong: true, serverTime: Date.now() }) },
  getConfig: { auth: false, run: async ({ db }) => getConfig(db) },
  init: { auth: false, run: async ({ db }) => initCollections(db) },

  login: { auth: false, run: auth.login },
  register: { auth: false, run: auth.register },
  loginByPassword: { auth: false, run: auth.loginByPassword },

  bindWechat: { auth: true, run: auth.bindWechat },
  setProfile: { auth: true, run: auth.setProfile },
  getMe: { auth: true, run: auth.getMe },
  logout: { auth: true, run: auth.logout },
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
    };
    if (def.auth) ctx.user = await requireUser(db, ctx.event.token);
    return def.run(ctx);
  };
}

exports.main = async (event) => createRouter(handlers)(event);
