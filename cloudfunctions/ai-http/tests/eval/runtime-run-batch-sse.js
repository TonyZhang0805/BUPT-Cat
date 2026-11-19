// 评测运行时（SSE 版）：由 automation_evaluate 调用，后台逐条跑并增量写 storage。
// 相比 JSON 版，能拿到真实首字延迟/流式事件，且 done 事件不依赖 callHTTPFunction 的 success 回调。
function runBatch(args) {
  const input = (Array.isArray(args) ? args[0] : args) || {};
  const cases = input.cases || [];
  const tokens = input.tokens || {};
  const runId = input.runId || 'run';
  const batchId = input.batchId || '0';
  const ENV = 'bupt-cat-ai-dev-d2flxvj1f4f2c53d';
  const key = 'aiEvalSse:' + runId + ':' + batchId;
  const state = { done: false, total: cases.length, results: [], updatedAt: Date.now() };

  function persist() {
    state.updatedAt = Date.now();
    try {
      wx.setStorageSync(key, JSON.stringify(state));
    } catch (e) {
      /* ignore */
    }
  }
  persist();

  function rawCall(token, opts, timeoutMs) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs || 75000);
      wx.cloud.callHTTPFunction(
        Object.assign(
          {
            name: 'ai-http',
            config: { env: ENV },
            header: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            success: function (res) {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve({ ok: true, statusCode: res.statusCode, data: res.data });
            },
            fail: function (err) {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve({ ok: false, error: (err && (err.errMsg || err.message)) || 'call failed' });
            },
          },
          opts
        )
      );
    });
  }

  function createSession(token) {
    let attempt = 0;
    function go() {
      attempt += 1;
      return rawCall(token, { path: '/api/ai/sessions', method: 'POST', data: {} }, 20000).then(function (res) {
        if (res.ok && res.data && res.data.session) return res.data.session._id;
        if (attempt < 2) return go();
        return Promise.reject(new Error('session_create_failed: ' + (res.error || JSON.stringify(res.data || {}))));
      });
    }
    return go();
  }

  function decodeFactory() {
    var pending = new Uint8Array(0);
    return function (input) {
      var bytes = new Uint8Array(input);
      var merged = new Uint8Array(pending.length + bytes.length);
      merged.set(pending, 0);
      merged.set(bytes, pending.length);
      var out = '';
      var i = 0;
      while (i < merged.length) {
        var b = merged[i];
        if (b < 0x80) {
          out += String.fromCharCode(b);
          i += 1;
          continue;
        }
        var need = 0;
        var cp = 0;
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
          i += 1;
          continue;
        }
        if (i + need >= merged.length) break;
        var ok = true;
        for (var j = 1; j <= need; j += 1) {
          if ((merged[i + j] & 0xc0) !== 0x80) {
            ok = false;
            break;
          }
          cp = (cp << 6) | (merged[i + j] & 0x3f);
        }
        if (!ok) {
          i += 1;
          continue;
        }
        if (cp <= 0xffff) out += String.fromCharCode(cp);
        else {
          var n = cp - 0x10000;
          out += String.fromCharCode(0xd800 + (n >> 10), 0xdc00 + (n & 0x3ff));
        }
        i += need + 1;
      }
      pending = merged.slice(i);
      return out;
    };
  }

  function chat(token, data) {
    return new Promise(function (resolve) {
      var text = '';
      var refs = [];
      var sources = [];
      var toolTrace = [];
      var usage = null;
      var cached = false;
      var finish = null;
      var error = null;
      var statusCode = 0;
      var ttft = null;
      var streamEvents = 0;
      var settled = false;
      var startedAt = Date.now();
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve({
          text: text,
          refs: refs,
          sources: sources,
          toolTrace: toolTrace,
          usage: usage,
          cached: cached,
          finish: null,
          error: { code: 'NETWORK', msgKey: 'err.network', reason: 'timeout' },
          statusCode: statusCode,
          ttftMs: ttft,
          streamEvents: streamEvents,
          ms: Date.now() - startedAt,
        });
      }, 45000);
      function done(finishReason) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          text: text,
          refs: refs,
          sources: sources,
          toolTrace: toolTrace,
          usage: usage,
          cached: cached,
          finish: finishReason || (error ? 'error' : 'stop'),
          error: error,
          statusCode: statusCode,
          ttftMs: ttft,
          streamEvents: streamEvents,
          ms: Date.now() - startedAt,
        });
      }
      var decode = decodeFactory();
      var buf = '';
      function handle(event, data) {
        streamEvents += 1;
        if (event === 'delta' && data && data.text) {
          if (ttft === null) ttft = Date.now() - startedAt;
          text += data.text;
        } else if (event === 'refs') {
          refs = (data && data.cats) || refs;
        } else if (event === 'sources') {
          sources = (data && data.items) || sources;
        } else if (event === 'done') {
          toolTrace = (data && data.toolTrace) || toolTrace;
          usage = (data && data.usage) || usage;
          cached = !!(data && data.cached);
          done('stop');
        } else if (event === 'stopped') {
          done('stopped');
        } else if (event === 'error') {
          error = data || { code: 'AI_UNAVAILABLE', msgKey: 'err.ai.unavailable' };
          done('error');
        }
      }
      function frame(textChunk) {
        buf += textChunk;
        var idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          var raw = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          var lines = raw.split('\n');
          var ev = 'message';
          var payload = '';
          for (var i = 0; i < lines.length; i += 1) {
            if (lines[i].indexOf('event:') === 0) ev = lines[i].slice(6).trim();
            else if (lines[i].indexOf('data:') === 0) payload += lines[i].slice(5).trim();
          }
          if (!payload) continue;
          var parsed = payload;
          try {
            parsed = JSON.parse(payload);
          } catch (e) {
            /* keep raw */
          }
          handle(ev, parsed);
        }
      }
      wx.cloud.callHTTPFunction({
        name: 'ai-http',
        config: { env: ENV },
        path: '/api/ai/chat',
        method: 'POST',
        header: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        data: data,
        enableChunked: true,
        onHeadersReceived: function (res) {
          if (res && res.statusCode) statusCode = res.statusCode;
        },
        onChunkedReceived: function (res) {
          var s = decode(res && res.data);
          if (s) frame(s);
        },
        success: function () {
          // done/error 事件应已到达；没到则等 timeout（不额外制造错误，避免丢失已收内容）
        },
        fail: function (err) {
          if (!error) error = { code: 'NETWORK', msgKey: 'err.network', reason: (err && (err.errMsg || err.message)) || 'fail' };
          done('error');
        },
      });
    });
  }

  function runCase(item) {
    const token = tokens[(item.setup && item.setup.user) || 'owner'] || tokens.owner;
    const turns = (item.setup && item.setup.turns) || [item.question];
    const startedAt = Date.now();
    return createSession(token).then(function (sessionId) {
      const records = [];
      let chain = Promise.resolve();
      turns.forEach(function (question, index) {
        chain = chain.then(function () {
          return chat(token, {
            sessionId: sessionId,
            question: question,
            lang: item.lang || 'zh',
            requestId: item.id + '-' + index + '-' + Date.now(),
          }).then(function (res) {
            records.push({
              question: question,
              statusCode: res.statusCode,
              ms: res.ms,
              ttftMs: res.ttftMs,
              streamEvents: res.streamEvents,
              content: res.text,
              refs: res.refs,
              sources: res.sources,
              toolTrace: res.toolTrace,
              usage: res.usage,
              cached: res.cached,
              finish: res.finish,
              error: res.error,
              callError: null,
            });
          });
        });
      });
      return chain.then(function () {
        return {
          id: item.id,
          category: item.category,
          lang: item.lang || 'zh',
          user: (item.setup && item.setup.user) || 'owner',
          sessionId: sessionId,
          ms: Date.now() - startedAt,
          turns: records,
          final: records[records.length - 1] || null,
        };
      });
    });
  }

  let chain = Promise.resolve();
  cases.forEach(function (item) {
    chain = chain
      .then(function () {
        return runCase(item);
      })
      .then(function (row) {
        state.results.push(row);
        persist();
      })
      .catch(function (e) {
        state.results.push({ id: item.id, error: 'runner_failed', detail: String(e) });
        persist();
      });
  });
  chain.then(function () {
    state.done = true;
    persist();
  });

  return { started: true, key: key, total: cases.length };
}
