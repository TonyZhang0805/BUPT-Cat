// 评测运行时入口：由 automation_evaluate 调用。
// 入参（数组第一个元素或对象）：{ cases, tokens:{owner,A,B}, runId, batchId }
// 立即返回；后台顺序执行，把结果增量写进 wx storage（键 aiEval:<runId>:<batchId>），
// 避免 automation_evaluate 等待长任务超时。
function runBatch(args) {
  const input = (Array.isArray(args) ? args[0] : args) || {};
  const cases = input.cases || [];
  const tokens = input.tokens || {};
  const runId = input.runId || 'run';
  const batchId = input.batchId || '0';
  const ENV = 'bupt-cat-ai-dev-d2flxvj1f4f2c53d';
  const key = 'aiEval:' + runId + ':' + batchId;
  const state = { done: false, total: cases.length, results: [], updatedAt: Date.now() };

  function persist() {
    state.updatedAt = Date.now();
    try {
      wx.setStorageSync(key, JSON.stringify(state));
    } catch (e) {
      /* storage 失败不阻塞运行 */
    }
  }
  persist();

  function call(token, opts) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve({ ok: false, error: 'call_timeout' });
      }, 45000);
      function finish(value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }
      function attempt(n) {
        wx.cloud.callHTTPFunction(
          Object.assign(
            {
              name: 'ai-http',
              config: { env: ENV },
              header: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
              success: function (res) {
                finish({ ok: true, statusCode: res.statusCode, data: res.data });
              },
              fail: function (err) {
                var msg = (err && (err.errMsg || err.message)) || 'call failed';
                if (n < 1) {
                  setTimeout(function () {
                    attempt(n + 1);
                  }, 300);
                  return;
                }
                finish({ ok: false, error: msg });
              },
            },
            opts
          )
        );
      }
      attempt(0);
    });
  }

  function runCase(item) {
    const token = tokens[(item.setup && item.setup.user) || 'owner'] || tokens.owner;
    const turns = (item.setup && item.setup.turns) || [item.question];
    const records = [];
    const startedAt = Date.now();
    return call(token, { path: '/api/ai/sessions', method: 'POST', data: {} }).then(function (created) {
      if (!created.ok || !created.data || !created.data.session) {
        return {
          id: item.id,
          category: item.category,
          lang: item.lang,
          user: (item.setup && item.setup.user) || 'owner',
          error: 'session_create_failed',
          detail: created,
          ms: Date.now() - startedAt,
        };
      }
      const sessionId = created.data.session._id;
      let chain = Promise.resolve();
      turns.forEach(function (question, index) {
        chain = chain.then(function () {
          const t0 = Date.now();
          return call(token, {
            path: '/api/ai/chat?json=1',
            method: 'POST',
            data: {
              sessionId: sessionId,
              question: question,
              lang: item.lang || 'zh',
              requestId: item.id + '-' + index + '-' + t0,
            },
          }).then(function (res) {
            const data = (res && res.data) || {};
            records.push({
              question: question,
              statusCode: res.statusCode,
              ms: Date.now() - t0,
              content: data.content || '',
              refs: data.refs || [],
              sources: data.sources || [],
              toolTrace: data.toolTrace || [],
              usage: data.usage || null,
              cached: !!data.cached,
              callError: res && res.ok === false ? res.error : null,
              error: data.ok === false ? { code: data.code, msgKey: data.msgKey } : null,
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
