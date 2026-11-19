// AI 会话列表的纯函数：时间格式化与标题兜底，便于 Node 单测。
function pad(n) {
  return n < 10 ? `0${n}` : String(n);
}

function formatSessionTime(ts, now) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const nowDate = new Date(typeof now === 'number' ? now : Date.now());
  const sameYear = d.getFullYear() === nowDate.getFullYear();
  const sameMonth = sameYear && d.getMonth() === nowDate.getMonth();
  const sameDay = sameMonth && d.getDate() === nowDate.getDate();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay) return hm;
  if (sameMonth) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
  if (sameYear) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function sessionTitle(session, fallback) {
  const title = session && typeof session.title === 'string' ? session.title.trim() : '';
  // 服务端新会话默认标题是中文「新对话」，英文界面要交给 i18n 兜底。
  return title && title !== '新对话' ? title : fallback || '';
}

function sessionPreview(session) {
  if (!session) return '';
  if (typeof session.lastPreview === 'string' && session.lastPreview) return session.lastPreview;
  return session.summary || '';
}

function mergeMessage(current, patch) {
  return Object.assign({}, current, patch);
}

module.exports = { formatSessionTime, sessionTitle, sessionPreview, mergeMessage };
