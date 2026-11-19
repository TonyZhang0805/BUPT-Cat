'use strict';

const CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'MUTED',
  'RATE_LIMIT',
  'VALIDATION',
  'CONFLICT',
  'AI_NOT_CONFIGURED',
  'INTERNAL',
];

const DEFAULT_MSG_KEY = {
  UNAUTHORIZED: 'err.UNAUTHORIZED',
  FORBIDDEN: 'err.FORBIDDEN',
  NOT_FOUND: 'err.NOT_FOUND',
  MUTED: 'err.MUTED',
  RATE_LIMIT: 'err.auth.tooManyAttempts',
  VALIDATION: 'err.VALIDATION',
  CONFLICT: 'err.CONFLICT',
  AI_NOT_CONFIGURED: 'err.AI_NOT_CONFIGURED',
  INTERNAL: 'err.INTERNAL',
};

class ApiError extends Error {
  constructor(code, msgKey, message) {
    super(message || code);
    this.name = 'ApiError';
    this.code = CODES.includes(code) ? code : 'VALIDATION';
    this.msgKey = msgKey || DEFAULT_MSG_KEY[this.code];
  }

  toResult() {
    return { ok: false, code: this.code, msgKey: this.msgKey };
  }
}

function ok(data) {
  return { ok: true, data: data === undefined ? null : data };
}

// message 只进日志；前端只认 msgKey
function fail(code, msgKey, message) {
  const out = { ok: false, code, msgKey: msgKey || DEFAULT_MSG_KEY[code] };
  if (message) out.message = message;
  return out;
}

module.exports = { ok, fail, ApiError, CODES, DEFAULT_MSG_KEY };
