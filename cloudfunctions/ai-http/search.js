'use strict';

const { postJson } = require('./llm');
const { projectSearchResults } = require('./data');
const { AppError } = require('./errors');

function normalizeZhipu(json) {
  const rows = (json && json.search_result) || [];
  return rows.map((row) => ({
    title: row.title,
    url: row.link,
    snippet: row.content,
    publishedAt: row.publish_date || null,
  }));
}

function normalizeBocha(json) {
  const pages =
    (json && json.data && json.data.webPages && json.data.webPages.value) ||
    (json && json.webPages && json.webPages.value) ||
    [];
  return pages.map((row) => ({
    title: row.name,
    url: row.url,
    snippet: row.summary || row.snippet,
    publishedAt: row.datePublished || null,
  }));
}

function normalizeTavily(json) {
  return ((json && json.results) || []).map((row) => ({
    title: row.title,
    url: row.url,
    snippet: row.content,
    publishedAt: row.published_date || null,
  }));
}

// 统一搜索接口；失败时抛 AI_UNAVAILABLE，由工具层降级为「无法联网核实」。
async function searchWeb({ config, query, maxResults, signal }) {
  const search = config.search || {};
  if (!search.enabled || search.provider === 'none') {
    return { provider: 'none', results: [], disabled: true };
  }
  const q = String(query || '').trim().slice(0, 200);
  if (!q) return { provider: search.provider, results: [] };

  let json;
  if (search.provider === 'zhipu') {
    json = await postJson({
      url: `${search.baseUrl}/web_search`,
      headers: { Authorization: `Bearer ${search.apiKey}` },
      body: {
        search_engine: search.engine || 'search_std',
        search_query: q,
        count: maxResults || search.maxResults || 5,
      },
      timeoutMs: search.timeoutMs,
      signal,
    });
    return {
      provider: 'zhipu',
      results: projectSearchResults(normalizeZhipu(json)),
    };
  }
  if (search.provider === 'bocha') {
    json = await postJson({
      url: `${search.baseUrl}/v1/web-search`,
      headers: { Authorization: `Bearer ${search.apiKey}` },
      body: { query: q, count: maxResults || search.maxResults || 5, summary: false },
      timeoutMs: search.timeoutMs,
      signal,
    });
    return {
      provider: 'bocha',
      results: projectSearchResults(normalizeBocha(json)),
    };
  }
  if (search.provider === 'tavily') {
    json = await postJson({
      url: `${search.baseUrl}/search`,
      headers: {},
      body: {
        api_key: search.apiKey,
        query: q,
        max_results: maxResults || search.maxResults || 5,
        search_depth: 'basic',
      },
      timeoutMs: search.timeoutMs,
      signal,
    });
    return {
      provider: 'tavily',
      results: projectSearchResults(normalizeTavily(json)),
    };
  }
  throw new AppError('AI_UNAVAILABLE', 'err.ai.unavailable', 503, 'unknown search provider');
}

module.exports = { searchWeb, normalizeZhipu, normalizeBocha, normalizeTavily };
