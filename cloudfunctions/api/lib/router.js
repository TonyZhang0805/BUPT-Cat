'use strict';

const { ok, fail, ApiError } = require('./respond');

// action 路由：统一把 handler 的返回 / 异常收敛成 {ok, data} | {ok:false, code, msgKey}
// 普通异常不外泄 message，只写日志。
function createRouter(handlers) {
  const table = handlers || {};
  return async function route(event) {
    const action = event && event.action;
    const handler = action ? table[action] : null;
    if (!handler) {
      return fail('VALIDATION', 'err.unknownAction', action ? `unknown action: ${action}` : 'missing action');
    }
    try {
      return ok(await handler(event));
    } catch (e) {
      if (e instanceof ApiError) return e.toResult();
      console.error(`[api] action=${action} failed:`, e);
      // 普通异常不代表「入参有问题」：用 INTERNAL，避免客户端把已落库的失败误当校验失败
      return fail('INTERNAL', 'err.INTERNAL');
    }
  };
}

module.exports = { createRouter };
