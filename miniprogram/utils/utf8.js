// 增量 UTF-8 解码：wx.cloud.callHTTPFunction 的 chunk 是 ArrayBuffer，
// 多字节字符可能被切在 chunk 边界上，逐块 decodeURIComponent(escape()) 会乱码。
// 纯 JS 实现（不依赖 TextDecoder，兼容低版本基础库），并保持未完成字节到下一块。

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof ArrayBuffer !== 'undefined' && input instanceof ArrayBuffer) return new Uint8Array(input);
  if (Array.isArray(input)) return new Uint8Array(input);
  if (input && input.buffer) return new Uint8Array(input.buffer);
  return new Uint8Array(0);
}

function fromCodePoint(cp) {
  if (cp <= 0xffff) return String.fromCharCode(cp);
  const n = cp - 0x10000;
  return String.fromCharCode(0xd800 + (n >> 10), 0xdc00 + (n & 0x3ff));
}

function createUtf8Decoder() {
  let pending = new Uint8Array(0);
  return {
    push(input) {
      const bytes = toBytes(input);
      if (!bytes.length) return '';
      const merged = new Uint8Array(pending.length + bytes.length);
      merged.set(pending, 0);
      merged.set(bytes, pending.length);
      let out = '';
      let i = 0;
      while (i < merged.length) {
        const b = merged[i];
        if (b < 0x80) {
          out += String.fromCharCode(b);
          i += 1;
          continue;
        }
        let need = 0;
        let cp = 0;
        if ((b & 0xe0) === 0xc0) {
          need = 1;
          cp = b & 0x1f;
        } else if ((b & 0xf0) === 0xe0) {
          need = 2;
          cp = b & 0x0f;
        } else if ((b & 0xf8) === 0xf0) {
          need = 3;
          cp = b & 0x07;
        } else {
          // 非法首字节：跳过，避免死循环
          i += 1;
          continue;
        }
        if (i + need >= merged.length) break; // 不完整，留到下一块
        let ok = true;
        for (let j = 1; j <= need; j += 1) {
          if ((merged[i + j] & 0xc0) !== 0x80) {
            ok = false;
            break;
          }
          cp = (cp << 6) | (merged[i + j] & 0x3f);
        }
        if (!ok) {
          i += 1; // 非法续字节：丢弃首字节，重新同步
          continue;
        }
        out += fromCodePoint(cp);
        i += need + 1;
      }
      pending = merged.slice(i);
      return out;
    },
    flush() {
      pending = new Uint8Array(0);
      return '';
    },
    get pendingLength() {
      return pending.length;
    },
  };
}

module.exports = { createUtf8Decoder };
