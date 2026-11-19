'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createUtf8Decoder } = require('../../../miniprogram/utils/utf8');
const { createSseParser } = require('../../../miniprogram/utils/sse');
const { formatSessionTime, sessionTitle, sessionPreview } = require('../../../miniprogram/utils/ai-format');

test('UTF-8 增量解码：中文/emoji 跨 chunk 不乱码', () => {
  const text = '橘座🐱很可爱';
  const bytes = Buffer.from(text, 'utf8');
  for (let cut = 1; cut < bytes.length; cut += 1) {
    const dec = createUtf8Decoder();
    const out = dec.push(bytes.slice(0, cut)) + dec.push(bytes.slice(cut));
    assert.strictEqual(out, text, `cut=${cut}`);
  }
});

test('UTF-8 增量解码：1/2/3/4 字节边界', () => {
  const samples = ['a', 'é', '猫', '🐱'];
  for (const s of samples) {
    const dec = createUtf8Decoder();
    const buf = Buffer.from(s, 'utf8');
    let out = '';
    for (const byte of buf) out += dec.push(Buffer.from([byte]));
    assert.strictEqual(out, s);
  }
});

test('SSE 解析：event/data 分帧 + 跨 chunk 拼接', () => {
  const events = [];
  const parser = createSseParser((event, data) => events.push({ event, data }));
  const payload = 'event: status\ndata: {"phase":"thinking"}\n\nevent: delta\ndata: {"text":"橘座"}\n\n';
  const buf = Buffer.from(payload, 'utf8');
  parser.push(buf.slice(0, 20));
  parser.push(buf.slice(20, 55));
  parser.push(buf.slice(55));
  parser.flush();
  assert.deepStrictEqual(
    events.map((e) => e.event),
    ['status', 'delta']
  );
  assert.strictEqual(events[1].data.text, '橘座');
});

test('会话时间格式：非法/0 时间返回空', () => {
  assert.strictEqual(formatSessionTime(0, 1), '');
  assert.strictEqual(formatSessionTime(undefined, 1), '');
});

test('会话时间格式：今天只显示时分', () => {
  const ts = new Date(2026, 10, 19, 9, 5).getTime();
  assert.strictEqual(formatSessionTime(ts, ts), '09:05');
  const older = new Date(2026, 9, 2, 8, 0).getTime();
  assert.strictEqual(formatSessionTime(older, ts), '10-02');
});

test('会话标题/摘要兜底', () => {
  assert.strictEqual(sessionTitle({ title: '  ' }, '未命名'), '未命名');
  assert.strictEqual(sessionTitle({ title: '新对话' }, '未命名'), '未命名');
  assert.strictEqual(sessionTitle({ title: '西土城的猫' }, 'x'), '西土城的猫');
  assert.strictEqual(sessionPreview({ lastPreview: '摘要' }), '摘要');
  assert.strictEqual(sessionPreview({ summary: 's' }), 's');
  assert.strictEqual(sessionPreview(null), '');
});
