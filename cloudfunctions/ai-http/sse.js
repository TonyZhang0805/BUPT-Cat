'use strict';

// SSE 写出与 JSON 收集器（transport=json 的降级/评测用）。
function createSseWriter(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  let closed = false;
  return {
    send(event, data) {
      if (closed) return;
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data || {})}\n\n`);
      } catch (e) {
        closed = true;
      }
    },
    ping() {
      if (closed) return;
      try {
        res.write(': ping\n\n');
      } catch (e) {
        closed = true;
      }
    },
    end() {
      if (closed) return;
      closed = true;
      try {
        res.end();
      } catch (e) {
        /* ignore */
      }
    },
    get closed() {
      return closed;
    },
  };
}

function createJsonWriter() {
  const events = [];
  let text = '';
  let done = null;
  let error = null;
  return {
    send(event, data) {
      events.push({ event, data });
      if (event === 'delta' && data && data.text) text += data.text;
      if (event === 'done') done = data;
      if (event === 'error') error = data;
    },
    ping() {},
    end() {},
    result() {
      return { ok: !error, text, done, error, events };
    },
  };
}

module.exports = { createSseWriter, createJsonWriter };
