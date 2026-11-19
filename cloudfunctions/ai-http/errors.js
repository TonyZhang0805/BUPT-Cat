'use strict';

// 统一错误：code 走客户端契约，msgKey 走 i18n；httpStatus 用于 JSON 响应。
class AppError extends Error {
  constructor(code, msgKey, httpStatus, message) {
    super(message || code);
    this.name = 'AppError';
    this.code = code;
    this.msgKey = msgKey;
    this.httpStatus = httpStatus || 500;
  }

  toResult() {
    return { ok: false, code: this.code, msgKey: this.msgKey };
  }
}

const E = {
  unauthorized: () => new AppError('UNAUTHORIZED', 'err.unauthorized', 401),
  forbidden: () => new AppError('FORBIDDEN', 'err.FORBIDDEN', 403),
  notFound: () => new AppError('NOT_FOUND', 'err.NOT_FOUND', 404),
  validation: (msg) => new AppError('VALIDATION', 'err.validation', 400, msg),
  conflict: (msg) => new AppError('CONFLICT', 'err.CONFLICT', 409, msg),
  notConfigured: () => new AppError('AI_NOT_CONFIGURED', 'err.AI_NOT_CONFIGURED', 503),
  rateLimit: () => new AppError('AI_RATE_LIMIT', 'err.ai.rateLimit', 429),
  dailyLimit: () => new AppError('AI_DAILY_LIMIT', 'err.ai.quota', 429),
  // AI_BUSY 的 msgKey 用旧客户端已有的 rateLimit 做兜底；新客户端按 code 覆盖为 busy 文案。
  busy: () => new AppError('AI_BUSY', 'err.ai.rateLimit', 429),
  quota: () => new AppError('AI_QUOTA', 'err.ai.quota', 429),
  unavailable: (msg) => new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, msg),
  internal: (msg) => new AppError('INTERNAL', 'err.INTERNAL', 500, msg),
};

module.exports = { AppError, E };
