'use strict';

// 共享内存假云数据库（node:test 用，不依赖 wx-server-sdk）。
// 支持：doc(id).get/update/set/remove、where(cond).{limit,skip,orderBy,get,update,remove,count}、
// add（_id 重复报错）、createCollection（已存在报错）、command.{inc,in,set,exists,neq,push}。
// strictCollections:true 时，访问未创建集合会抛错（用于验证「集合不存在按空处理 / ensure 后写入」）。
// latency:{get,update,remove,add} 给对应操作加毫秒延迟，用于放大并发读-改-写竞态（默认 0，不影响其它测试）。

function clone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function alreadyExistsError() {
  const e = new Error('collection already exists');
  e.errCode = -502005;
  return e;
}

function createFakeDb(initial, options) {
  const opts = options || {};
  const collections = new Map();
  for (const name of Object.keys(initial || {})) {
    collections.set(
      name,
      new Map((initial[name] || []).map((doc) => [doc._id, clone(doc)]))
    );
  }
  const strict = opts.strictCollections === true;
  const latency = opts.latency || {};
  const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
  const state = { creates: [], adds: [], updates: [], removes: [], queries: [] };

  function requireCollection(name) {
    if (!collections.has(name)) {
      if (strict) {
        const e = new Error(`collection ${name} does not exist`);
        e.errCode = -502005;
        throw e;
      }
      collections.set(name, new Map());
    }
    return collections.get(name);
  }

  const applyData = (target, data) => {
    for (const key of Object.keys(data || {})) {
      const value = data[key];
      if (value && typeof value === 'object' && '__inc' in value) {
        target[key] = (target[key] || 0) + value.__inc;
      } else if (value && typeof value === 'object' && '__push' in value) {
        // 模拟云数据库 db.command.push：原子追加，读-改-写竞态下也不会覆盖别的写入
        if (!Array.isArray(target[key])) target[key] = [];
        const list = Array.isArray(value.__push) ? value.__push : [value.__push];
        list.forEach((item) => target[key].push(clone(item)));
      } else if (value && typeof value === 'object' && '__set' in value) {
        target[key] = clone(value.__set);
      } else {
        target[key] = clone(value);
      }
    }
  };

  const matchValue = (actual, expected) => {
    if (expected && typeof expected === 'object') {
      if ('__in' in expected) return expected.__in.indexOf(actual) >= 0;
      if ('__exists' in expected) return expected.__exists ? actual !== undefined : actual === undefined;
      if ('__neq' in expected) return actual !== expected.__neq;
      if ('__lt' in expected) return actual < expected.__lt;
      if ('__lte' in expected) return actual <= expected.__lte;
      if ('__gt' in expected) return actual > expected.__gt;
      if ('__gte' in expected) return actual >= expected.__gte;
    }
    return actual === expected;
  };

  const matches = (doc, cond) => Object.keys(cond || {}).every((key) => matchValue(doc[key], cond[key]));

  function buildQuery(name, cond) {
    const base = () => [...requireCollection(name).values()].filter((doc) => matches(doc, cond));
    const q = {
      _skip: 0,
      _limit: null,
      _order: null,
      skip(n) {
        q._skip = Number(n) || 0;
        return q;
      },
      limit(n) {
        q._limit = Number(n);
        return q;
      },
      orderBy(field, direction) {
        q._order = { field, direction: direction === 'desc' ? -1 : 1 };
        return q;
      },
      async get() {
        await sleep(latency.get);
        state.queries.push({ name, cond: clone(cond || {}), skip: q._skip, limit: q._limit });
        let rows = base();
        if (q._order) {
          const { field, direction } = q._order;
          rows = rows.slice().sort((a, b) => {
            const av = a[field] === undefined ? 0 : a[field];
            const bv = b[field] === undefined ? 0 : b[field];
            if (av < bv) return -1 * direction;
            if (av > bv) return 1 * direction;
            return 0;
          });
        }
        if (q._skip) rows = rows.slice(q._skip);
        if (q._limit !== null) rows = rows.slice(0, q._limit);
        return { data: rows.map(clone) };
      },
      async count() {
        return { total: base().length };
      },
      async update({ data }) {
        await sleep(latency.update);
        const hits = base();
        state.updates.push({ name, where: clone(cond || {}), data: clone(data) });
        hits.forEach((doc) => applyData(doc, data));
        return { stats: { updated: hits.length } };
      },
      async remove() {
        await sleep(latency.remove);
        const col = requireCollection(name);
        const hits = base();
        state.removes.push({ name, where: clone(cond || {}), count: hits.length });
        hits.forEach((doc) => col.delete(doc._id));
        return { stats: { removed: hits.length } };
      },
    };
    return q;
  }

  let idSeq = 0;
  function collection(name) {
    return {
      doc(id) {
        return {
          async get() {
            await sleep(latency.get);
            const col = requireCollection(name);
            if (!col.has(id)) throw new Error('document does not exist');
            return { data: clone(col.get(id)) };
          },
          async update({ data }) {
            await sleep(latency.update);
            state.updates.push({ name, id, data: clone(data) });
            const col = requireCollection(name);
            const doc = col.get(id);
            if (!doc) return { stats: { updated: 0 } };
            applyData(doc, data);
            return { stats: { updated: 1 } };
          },
          async set({ data }) {
            await sleep(latency.update);
            state.updates.push({ name, id, data: clone(data) });
            requireCollection(name).set(id, { _id: id, ...clone(data) });
            return { stats: { updated: 1 } };
          },
          async remove() {
            await sleep(latency.remove);
            const removed = requireCollection(name).delete(id) ? 1 : 0;
            state.removes.push({ name, id, count: removed });
            return { stats: { removed } };
          },
        };
      },
      where(cond) {
        return buildQuery(name, cond);
      },
      async add({ data }) {
        await sleep(latency.add);
        const col = requireCollection(name);
        const doc = clone(data);
        if (doc._id === undefined) {
          idSeq += 1;
          doc._id = `auto-${idSeq}`;
        }
        if (col.has(doc._id)) throw new Error('duplicate key');
        col.set(doc._id, doc);
        state.adds.push({ name, data: doc });
        return { _id: doc._id };
      },
      async count() {
        return { total: requireCollection(name).size };
      },
    };
  }

  return {
    state,
    collections,
    command: {
      inc: (n) => ({ __inc: n }),
      in: (list) => ({ __in: list }),
      set: (value) => ({ __set: value }),
      exists: (value) => ({ __exists: value }),
      neq: (value) => ({ __neq: value }),
      lt: (value) => ({ __lt: value }),
      lte: (value) => ({ __lte: value }),
      gt: (value) => ({ __gt: value }),
      gte: (value) => ({ __gte: value }),
      // 与 wx-server-sdk 一致：push(数组) 逐个追加；push(值) 追加一个
      push: (values) => ({ __push: Array.isArray(values) ? values : [values] }),
    },
    collection,
    async createCollection(name) {
      state.creates.push(name);
      if (collections.has(name)) throw alreadyExistsError();
      collections.set(name, new Map());
      return { errMsg: 'createCollection:ok' };
    },
    all(name) {
      return [...requireCollection(name).values()].map(clone);
    },
    get(name, id) {
      const col = requireCollection(name);
      return col.has(id) ? clone(col.get(id)) : null;
    },
  };
}

module.exports = { createFakeDb, clone };
