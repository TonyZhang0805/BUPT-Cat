'use strict';

const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const { createRouter } = require('./lib/router');
const { getConfig, initCollections } = require('./lib/bootstrap');

const handlers = {
  ping: async () => ({ pong: true, serverTime: Date.now() }),
  getConfig: async () => getConfig(db),
  init: async () => initCollections(db),
};

exports.main = async (event) => createRouter(handlers)(event);
