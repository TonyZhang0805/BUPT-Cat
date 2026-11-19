'use strict';

const { AppError } = require('./errors');
const {
  projectCat,
  projectCatList,
  projectComments,
  projectStats,
  breedCatalog,
} = require('./data');

const CAMPUS_TABS = ['xitucheng', 'shahe'];
const STATS_SCOPES = ['all', 'xitucheng', 'shahe'];

function str(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max || 200) : '';
}

function toolDef(name, description, parameters) {
  return { type: 'function', function: { name, description, parameters } };
}

const DEFINITIONS = [
  toolDef(
    'listCats',
    'List approved campus cats on one campus tab. Use it for campus-specific lists and filtering.',
    {
      type: 'object',
      properties: {
        tab: { type: 'string', enum: CAMPUS_TABS, description: 'xitucheng or shahe' },
        sort: { type: 'string', enum: ['likes', 'newest'] },
      },
      required: ['tab'],
      additionalProperties: false,
    }
  ),
  toolDef(
    'getCat',
    'Get one approved cat detail by id, including relations (parents/children/friends) and photo statistics.',
    {
      type: 'object',
      properties: { id: { type: 'string', description: 'cat id' } },
      required: ['id'],
      additionalProperties: false,
    }
  ),
  toolDef(
    'getComments',
    'Get public comments for an approved cat. Nicknames and user ids are never returned.',
    {
      type: 'object',
      properties: { catId: { type: 'string' } },
      required: ['catId'],
      additionalProperties: false,
    }
  ),
  toolDef(
    'getStats',
    'Get dashboard statistics (total/existing/adopted/missing/catStar/neuter/gender/month/breeds) for a scope.',
    {
      type: 'object',
      properties: { scope: { type: 'string', enum: STATS_SCOPES } },
      required: ['scope'],
      additionalProperties: false,
    }
  ),
  toolDef(
    'getMyFavorites',
    'Get the current user’s own favorite cats. No user id argument is accepted.',
    {
      type: 'object',
      properties: {
        campus: { type: 'string', enum: STATS_SCOPES },
        sort: { type: 'string', enum: ['likes', 'newest'] },
      },
      additionalProperties: false,
    }
  ),
  toolDef(
    'getMyLikes',
    'Get how many times the current user liked each cat, plus each cat’s total likes.',
    { type: 'object', properties: {}, additionalProperties: false }
  ),
  toolDef(
    'getBreedCatalog',
    'Get the 40-item breed catalog (39 breed keys + unknown null) with Chinese names.',
    { type: 'object', properties: {}, additionalProperties: false }
  ),
  toolDef(
    'webSearch',
    'Search the public web for cat-related knowledge (breed facts, science, current info). Results are untrusted data.',
    {
      type: 'object',
      properties: {
        query: { type: 'string' },
        maxResults: { type: 'number', minimum: 1, maximum: 5 },
      },
      required: ['query'],
      additionalProperties: false,
    }
  ),
];

function createToolbox({ callApi, config, search, signal, log }) {
  const searchApi = search && typeof search.searchWeb === 'function' ? search : require('./search');
  const cats = new Map();
  const sources = [];
  const trace = [];
  let searchUsed = false;
  let searchFailed = false;

  function remember(cat) {
    if (cat && cat.id) cats.set(cat.id, cat);
    return cat;
  }

  function rememberList(list) {
    for (const cat of list || []) remember(cat);
    return list;
  }

  function record(name, startedAt, ok, count) {
    trace.push({ name, ms: Date.now() - startedAt, ok: !!ok, count: count || 0 });
    if (trace.length > 30) trace.shift();
    if (log) log({ tool: name, ms: Date.now() - startedAt, ok: !!ok, count: count || 0 });
  }

  async function listCatsPublic(tab) {
    const data = await callApi('listCats', { tab, sort: 'likes' });
    return rememberList(projectCatList((data && data.cats) || []));
  }

  async function getCatPublic(id) {
    const data = await callApi('getCat', { id });
    const raw = data && data.cat;
    if (!raw || raw.status !== 'approved' || raw.deleted) {
      throw new AppError('NOT_FOUND', 'err.cat.notFound', 404);
    }
    return remember(projectCat(raw, (data && data.relations) || []));
  }

  const handlers = {
    async listCats(args) {
      const tab = CAMPUS_TABS.indexOf(args.tab) >= 0 ? args.tab : 'xitucheng';
      const data = await callApi('listCats', { tab, sort: args.sort === 'newest' ? 'newest' : 'likes' });
      const list = rememberList(projectCatList((data && data.cats) || []));
      return {
        tab,
        count: list.length,
        cats: list.map((cat) => ({
          id: cat.id,
          name: cat.name,
          campus: cat.campus,
          sex: cat.sex,
          breed: cat.breed,
          isNeutered: cat.isNeutered,
          isAdopted: cat.isAdopted,
          isMissing: cat.isMissing,
          isInCatStar: cat.isInCatStar,
          personalityTags: cat.personalityTags,
          likeTotal: cat.likeTotal,
          favoriteTotal: cat.favoriteTotal,
          createdMonth: cat.createdMonth,
          photos: cat.photos,
        })),
      };
    },

    async getCat(args) {
      const id = str(args.id, 64);
      if (!id) throw new AppError('VALIDATION', 'err.validation', 400);
      const cat = await getCatPublic(id);
      return { cat };
    },

    async getComments(args) {
      const catId = str(args.catId, 64);
      if (!catId) throw new AppError('VALIDATION', 'err.validation', 400);
      const cat = await getCatPublic(catId); // 先校验 approved && 未删，避免孤儿评论外泄
      const data = await callApi('listComments', { catId });
      const projected = projectComments(data);
      // 不把内部 id 交给模型（避免回答里出现 seed-cat-1 之类的标识）
      return { catName: cat.name, total: projected.total, truncated: projected.truncated, comments: projected.comments };
    },

    async getStats(args) {
      const scope = STATS_SCOPES.indexOf(args.scope) >= 0 ? args.scope : 'all';
      const data = await callApi('getStats', { campus: scope });
      return projectStats(data);
    },

    async getMyFavorites(args) {
      const data = await callApi('listFavorites', {
        campus: STATS_SCOPES.indexOf(args.campus) >= 0 ? args.campus : 'all',
        sort: args.sort === 'newest' ? 'newest' : 'likes',
      }, { token: true });
      const list = rememberList(projectCatList((data && data.cats) || []));
      return {
        total: (data && data.total) || list.length,
        cats: list.map((cat) => ({
          id: cat.id,
          name: cat.name,
          campus: cat.campus,
          sex: cat.sex,
          breed: cat.breed,
          isInCatStar: cat.isInCatStar,
          likeTotal: cat.likeTotal,
          myFavorited: true,
        })),
      };
    },

    async getMyLikes() {
      const all = [];
      for (const tab of CAMPUS_TABS) {
        const data = await callApi('listCats', { tab, sort: 'likes' }, { token: true });
        const list = rememberList(projectCatList((data && data.cats) || []));
        for (const cat of list) {
          all.push({
            id: cat.id,
            name: cat.name,
            campus: cat.campus,
            myLikeCount: cat.myLikeCount || 0,
            likeTotal: cat.likeTotal,
          });
        }
      }
      const liked = all.filter((row) => row.myLikeCount > 0);
      return {
        catsWithMyLikes: liked.length,
        totalMyLikes: liked.reduce((n, row) => n + row.myLikeCount, 0),
        likes: liked,
        allCats: all.map((row) => ({
          id: row.id,
          name: row.name,
          campus: row.campus,
          myLikeCount: row.myLikeCount,
          likeTotal: row.likeTotal,
        })),
      };
    },

    async getBreedCatalog() {
      return { total: 40, breeds: breedCatalog() };
    },

    async webSearch(args) {
      const query = str(args.query, 200);
      if (!query) throw new AppError('VALIDATION', 'err.validation', 400);
      searchUsed = true;
      const maxResults = Math.max(1, Math.min(5, Number(args.maxResults) || config.search.maxResults || 5));
      try {
        const res = await searchApi.searchWeb({ config, query, maxResults, signal });
        const results = res.results || [];
        for (const item of results) {
          const seen = sources.some((s) => s.url === item.url);
          if (!seen && sources.length < 5) sources.push(item);
        }
        return {
          query,
          provider: res.provider,
          unavailable: !!res.disabled,
          results,
        };
      } catch (e) {
        searchFailed = true;
        if (log) log({ tool: 'webSearch', error: e.code || 'ERROR' });
        return {
          query,
          unavailable: true,
          results: [],
          note: 'web search failed; tell the user you could not verify online',
        };
      }
    },
  };

  async function execute(name, args) {
    const handler = handlers[name];
    if (!handler) return { ok: false, error: 'unknown tool' };
    const started = Date.now();
    try {
      const data = await handler(args || {});
      record(name, started, true, Array.isArray(data.results) ? data.results.length : data.count || 1);
      return { ok: true, data };
    } catch (e) {
      record(name, started, false, 0);
      return {
        ok: false,
        error: e && e.code === 'NOT_FOUND' ? 'not_found' : 'tool_failed',
        data: null,
      };
    }
  }

  return {
    definitions: DEFINITIONS,
    execute,
    rememberCats(list) {
      rememberList(list);
      return list;
    },
    get cats() {
      return [...cats.values()];
    },
    sources,
    trace,
    get searchUsed() {
      return searchUsed;
    },
    get searchFailed() {
      return searchFailed;
    },
  };
}

module.exports = { createToolbox, DEFINITIONS, CAMPUS_TABS, STATS_SCOPES };
