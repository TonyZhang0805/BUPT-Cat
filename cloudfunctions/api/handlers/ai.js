'use strict';

// AI 取数接口（PRD §3.8 / §5.5）：公开只读；不含 location/照片/uploader/openid 等敏感字段。
// aiAsk 仍是占位（AI_NOT_CONFIGURED），本 action 只提供脱敏快照。

const { buildAiSnapshot } = require('../lib/ai-context');

async function getAiSnapshot({ db }) {
  return buildAiSnapshot(db);
}

module.exports = { getAiSnapshot };
