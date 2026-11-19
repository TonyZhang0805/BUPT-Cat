// SSE 分帧 + 增量 UTF-8 解码（chunk 可能截断多字节字符）。
const { createUtf8Decoder } = require('./utf8');

function createSseParser(onEvent, options) {
  const decoder = createUtf8Decoder();
  const onRaw = options && typeof options.onRaw === 'function' ? options.onRaw : null;
  let buffer = '';
  let eventName = 'message';
  let dataLines = [];

  function dispatch() {
    if (!dataLines.length) {
      eventName = 'message';
      return;
    }
    const data = dataLines.join('\n');
    const name = eventName;
    dataLines = [];
    eventName = 'message';
    let parsed = data;
    try {
      parsed = JSON.parse(data);
    } catch (e) {
      /* 非 JSON 数据原样回调 */
    }
    onEvent(name, parsed, data);
  }

  return {
    push(chunk) {
      const text = decoder.push(chunk);
      if (!text) return;
      if (onRaw) onRaw(text);
      buffer += text;
      let idx = buffer.indexOf('\n');
      while (idx >= 0) {
        let line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (line === '') dispatch();
        else if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        idx = buffer.indexOf('\n');
      }
    },
    flush() {
      const text = decoder.flush();
      if (text) {
        if (onRaw) onRaw(text);
        buffer += text;
      }
      if (buffer.trim() && buffer.startsWith('data:')) dataLines.push(buffer.trim().slice(5).trimStart());
      dispatch();
    },
  };
}

module.exports = { createSseParser };
