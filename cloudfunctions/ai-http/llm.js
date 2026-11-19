'use strict';

const https = require('https');
const { StringDecoder } = require('string_decoder');
const { AppError } = require('./errors');
const { isHttps } = require('./config');

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function postJson({ url, headers, body, timeoutMs, signal }) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch (e) {
      reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'bad provider url'));
      return;
    }
    if (target.protocol !== 'https:' || !isHttps(url)) {
      reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'provider must be https'));
      return;
    }
    const payload = Buffer.from(JSON.stringify(body || {}), 'utf8');
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: Object.assign(
          {
            'Content-Type': 'application/json',
            'Content-Length': payload.length,
            Accept: 'application/json',
          },
          headers || {}
        ),
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('response too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(
              new AppError(
                'AI_UNAVAILABLE',
                'err.ai.unavailable',
                503,
                `upstream http ${res.statusCode}: ${text.slice(0, 200)}`
              )
            );
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (e) {
            reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'bad upstream json'));
          }
        });
      }
    );
    req.setTimeout(timeoutMs || 30000, () => {
      req.destroy(new Error('upstream timeout'));
    });
    req.on('error', (e) => {
      if (signal && signal.aborted) {
        reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'aborted'));
        return;
      }
      reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, (e && e.message) || 'upstream error'));
    });
    if (signal) {
      if (signal.aborted) {
        req.destroy();
        return;
      }
      signal.addEventListener('abort', () => req.destroy(new Error('aborted')), { once: true });
    }
    req.write(payload);
    req.end();
  });
}

// 增量 SSE 解析：StringDecoder 处理跨 chunk 的多字节 UTF-8，避免中文乱码。
function createSseParser(onEvent) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  let eventName = 'message';
  let dataLines = [];

  function dispatch() {
    if (!dataLines.length) {
      eventName = 'message';
      return;
    }
    const data = dataLines.join('\n');
    dataLines = [];
    const name = eventName;
    eventName = 'message';
    try {
      onEvent(name, data);
    } catch (e) {
      // 解析回调里的异常由调用方处理（例如 JSON.parse 失败）
      throw e;
    }
  }

  return {
    push(chunk) {
      buffer += decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      let idx = buffer.indexOf('\n');
      while (idx >= 0) {
        let line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (line === '') {
          dispatch();
        } else if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
        idx = buffer.indexOf('\n');
      }
    },
    end() {
      buffer += decoder.end();
      if (buffer.trim()) {
        const line = buffer.trim();
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      dispatch();
    },
  };
}

function buildChatBody(provider, messages, tools, stream) {
  const body = {
    model: provider.model,
    messages,
    stream: !!stream,
    temperature: provider.temperature,
    max_tokens: provider.maxOutputTokens,
  };
  if (provider.thinking === 'disabled') body.thinking = { type: 'disabled' };
  if (tools && tools.length && provider.supportsTools) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if (stream) body.stream_options = { include_usage: true };
  return body;
}

function mergeToolCalls(target, deltas) {
  for (const delta of deltas || []) {
    const index = typeof delta.index === 'number' ? delta.index : 0;
    if (!target[index]) target[index] = { id: '', type: 'function', function: { name: '', arguments: '' } };
    const slot = target[index];
    if (delta.id) slot.id = delta.id;
    if (delta.type) slot.type = delta.type;
    if (delta.function) {
      if (delta.function.name) slot.function.name += delta.function.name;
      if (delta.function.arguments) slot.function.arguments += delta.function.arguments;
    }
  }
}

// 流式调用。onDelta 只在有正文增量时调用（reasoning 内容不泄漏给客户端）。
function streamChat({ provider, messages, tools, timeoutMs, signal, onDelta, onReasoning }) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(`${provider.baseUrl}/chat/completions`);
    } catch (e) {
      reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'bad provider url'));
      return;
    }
    const body = Buffer.from(
      JSON.stringify(buildChatBody(provider, messages, tools, true)),
      'utf8'
    );
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': body.length,
          Authorization: `Bearer ${provider.apiKey}`,
          Accept: 'text/event-stream',
        },
      },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            reject(
              new AppError(
                'AI_UNAVAILABLE',
                'err.ai.unavailable',
                503,
                `upstream http ${res.statusCode}: ${Buffer.concat(chunks).toString('utf8').slice(0, 200)}`
              )
            );
          });
          return;
        }
        let content = '';
        let reasoning = '';
        let usage = null;
        let finishReason = null;
        const toolCalls = [];
        let finished = false;
        const parser = createSseParser((name, data) => {
          if (data === '[DONE]') return;
          let obj;
          try {
            obj = JSON.parse(data);
          } catch (e) {
            return; // 忽略无法解析的注释/脏块
          }
          if (obj.usage) {
            usage = {
              in: obj.usage.prompt_tokens || 0,
              out: obj.usage.completion_tokens || 0,
              cached: obj.usage.prompt_cache_hit_tokens || 0,
            };
          }
          const choice = obj.choices && obj.choices[0];
          if (!choice) return;
          if (choice.finish_reason) finishReason = choice.finish_reason;
          const delta = choice.delta || {};
          if (delta.reasoning_content) {
            reasoning += delta.reasoning_content;
            if (onReasoning) onReasoning(delta.reasoning_content);
          }
          if (typeof delta.content === 'string' && delta.content) {
            content += delta.content;
            if (onDelta) onDelta(delta.content);
          }
          if (Array.isArray(delta.tool_calls)) mergeToolCalls(toolCalls, delta.tool_calls);
        });
        res.on('data', (chunk) => {
          try {
            parser.push(chunk);
          } catch (e) {
            req.destroy(e);
          }
        });
        res.on('end', () => {
          parser.end();
          finished = true;
          resolve({
            content,
            reasoning,
            usage,
            finishReason,
            toolCalls: toolCalls.filter((t) => t && t.function && t.function.name),
          });
        });
        res.on('error', (e) => {
          if (!finished) reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, e.message));
        });
      }
    );
    req.setTimeout(timeoutMs || provider.timeoutMs || 30000, () => req.destroy(new Error('upstream timeout')));
    req.on('error', (e) => {
      if (signal && signal.aborted) {
        reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'aborted'));
        return;
      }
      reject(new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, (e && e.message) || 'upstream error'));
    });
    if (signal) {
      if (signal.aborted) {
        req.destroy();
        return;
      }
      signal.addEventListener('abort', () => req.destroy(new Error('aborted')), { once: true });
    }
    req.write(body);
    req.end();
  });
}

// 非流式（压缩摘要用）
async function chat({ provider, messages, timeoutMs, signal }) {
  const text = await postJson({
    url: `${provider.baseUrl}/chat/completions`,
    headers: { Authorization: `Bearer ${provider.apiKey}` },
    body: buildChatBody(provider, messages, null, false),
    timeoutMs: timeoutMs || provider.timeoutMs || 30000,
    signal,
  });
  const choice = text && text.choices && text.choices[0];
  const message = (choice && choice.message) || {};
  return {
    content: typeof message.content === 'string' ? message.content : '',
    usage: text.usage
      ? { in: text.usage.prompt_tokens || 0, out: text.usage.completion_tokens || 0 }
      : null,
    finishReason: (choice && choice.finish_reason) || null,
  };
}

module.exports = { postJson, createSseParser, streamChat, chat, buildChatBody };
