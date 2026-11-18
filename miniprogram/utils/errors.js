// 错误码 → 文案 key。前端只按 code 分支，不存中文。
const CODE_KEY = {
  UNAUTHORIZED: 'err.UNAUTHORIZED',
  FORBIDDEN: 'err.FORBIDDEN',
  NOT_FOUND: 'err.NOT_FOUND',
  MUTED: 'err.MUTED',
  VALIDATION: 'err.VALIDATION',
  CONFLICT: 'err.CONFLICT',
  AI_NOT_CONFIGURED: 'err.AI_NOT_CONFIGURED',
  INTERNAL: 'err.INTERNAL',
  NETWORK: 'err.network',
};

function keyForCode(code) {
  return CODE_KEY[code] || 'err.VALIDATION';
}

// 云函数返回体 → 文案 key
function keyForResult(result) {
  if (!result) return 'err.VALIDATION';
  if (result.msgKey) return result.msgKey;
  return keyForCode(result.code);
}

// 前端抛出的错误对象 → 文案 key
function keyForError(err) {
  if (!err) return 'err.VALIDATION';
  if (err.msgKey) return err.msgKey;
  if (err.code) return keyForCode(err.code);
  return 'err.network';
}

module.exports = { CODE_KEY, keyForCode, keyForResult, keyForError };
