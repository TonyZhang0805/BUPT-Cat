'use strict';

// AI 唯一允许进 prompt 的数据视图：在 api 投影结果之上再做一次白名单重建。
// 绝不透传 location / photos 原数组 / uploader / nickname / 用户字段。

const MONTH_OFFSET_MS = 8 * 60 * 60 * 1000;

const BREED_GROUPS = [
  {
    key: 'farm',
    names: {
      lihua: '狸花猫',
      liwhite: '狸白',
      orange: '橘猫',
      orange_white: '橘白',
      calico: '三花',
      caili: '彩狸',
      tortoiseshell: '玳瑁',
      tortie_white: '玳瑁加白',
      tuxedo: '奶牛',
      black: '黑猫',
      white: '白猫',
      lion: '山东狮子猫',
      jianzhou: '四川简州猫',
      sparrow: '雀猫（麻猫）',
    },
  },
  {
    key: 'pedigree',
    names: {
      british_blue: '英短·蓝猫',
      british_blue_white: '英短·蓝白',
      british_silver: '英短·银渐层',
      british_gold: '英短·金渐层',
      american_tabby: '美短·虎斑',
      american_cheese: '美短·起司',
      ragdoll: '布偶',
      siamese: '暹罗',
      exotic: '加菲（异国短毛）',
      persian: '波斯',
      chinchilla: '金吉拉',
      maine_coon: '缅因',
      scottish_fold: '苏格兰折耳',
      russian_blue: '俄罗斯蓝猫',
      bombay: '孟买',
      bengal: '孟加拉豹猫',
      abyssinian: '阿比西尼亚',
      devon_rex: '德文卷毛',
      sphynx: '斯芬克斯无毛',
      munchkin: '曼基康矮脚',
      norwegian: '挪威森林',
      birman: '伯曼',
      turkish_angora: '土耳其安哥拉',
      himalayan: '喜马拉雅',
    },
  },
  { key: 'mixed', names: { mixed: '混血（串串）' } },
];

const BREED_KEYS = BREED_GROUPS.reduce((acc, g) => acc.concat(Object.keys(g.names)), []);

const RELATION_ZH = {
  friend: '朋友',
  mother: '妈妈',
  father: '爸爸',
  son: '儿子',
  daughter: '女儿',
  child: '孩子',
};

function monthKey(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  const d = new Date(ts + MONTH_OFFSET_MS);
  const m = d.getUTCMonth() + 1;
  return `${d.getUTCFullYear()}-${m < 10 ? '0' : ''}${m}`;
}

function truncate(text, max) {
  const s = typeof text === 'string' ? text : '';
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function countByMonth(list, keyFn) {
  const out = {};
  for (const item of list) {
    const key = keyFn(item);
    if (!key) continue;
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

// 只统计 approved 照片；pending/rejected 一律不可见。
function photoStats(photos) {
  const approved = (Array.isArray(photos) ? photos : []).filter(
    (p) => p && p.status === 'approved'
  );
  const taken = countByMonth(approved, (p) => (typeof p.takenMonth === 'string' ? p.takenMonth : null));
  const uploaded = countByMonth(approved, (p) => monthKey(p.createdAt));
  const months = Object.keys(uploaded).sort();
  const takenMonths = Object.keys(taken).sort();
  return {
    count: approved.length,
    takenMonths: taken,
    uploadedMonths: uploaded,
    latestUploadMonth: months.length ? months[months.length - 1] : null,
    latestTakenMonth: takenMonths.length ? takenMonths[takenMonths.length - 1] : null,
  };
}

function projectRelation(row) {
  if (!row || !row.name) return null;
  return {
    catId: row.catId || null,
    name: row.name,
    campus: row.campus || null,
    sex: row.sex === undefined ? null : row.sex,
    breed: row.breed === undefined ? null : row.breed,
    type: row.type || null,
    typeZh: RELATION_ZH[row.type] || row.type || null,
  };
}

function projectCat(cat, relations) {
  if (!cat || !cat._id) return null;
  return {
    id: cat._id,
    name: cat.name || '',
    campus: cat.campus || null,
    sex: cat.sex === undefined ? null : cat.sex,
    breed: cat.breed === undefined ? null : cat.breed,
    birthYear: cat.birthYear === undefined ? null : cat.birthYear,
    birthMonth: cat.birthMonth === undefined ? null : cat.birthMonth,
    isNeutered: cat.isNeutered === true,
    isAdopted: cat.isAdopted === true,
    isMissing: cat.isMissing === true,
    isInCatStar: cat.isInCatStar === true,
    personalityTags: Array.isArray(cat.personalityTags) ? cat.personalityTags.slice(0, 4) : [],
    intro: truncate(cat.intro, 120),
    likeTotal: typeof cat.likeTotal === 'number' ? cat.likeTotal : 0,
    favoriteTotal: typeof cat.favoriteTotal === 'number' ? cat.favoriteTotal : 0,
    createdMonth: monthKey(cat.createdAt),
    photos: photoStats(cat.photos),
    relations: (relations || []).map(projectRelation).filter(Boolean),
    myLikeCount: typeof cat.myLikeCount === 'number' ? cat.myLikeCount : undefined,
    myFavorited: typeof cat.myFavorited === 'boolean' ? cat.myFavorited : undefined,
  };
}

function projectCatList(cats, relationsByCat) {
  return (cats || [])
    .map((cat) => projectCat(cat, relationsByCat && relationsByCat[cat._id]))
    .filter(Boolean);
}

// 评论：只保留内容+时间，去昵称/userId/canDelete。
function projectComments(result) {
  const all = (result && result.comments) || [];
  // 评论只作为辅助证据：最多 20 条进入 prompt，避免 100 条长评论撑爆上下文。
  const list = all.slice(0, 20);
  return {
    total: all.length,
    truncated: all.length > 20,
    comments: list.map((c) => ({
      content: truncate(c && c.content, 200),
      createdAt: (c && c.createdAt) || null,
    })),
  };
}

// 看板：按白名单重建（即使上游多返回字段也不会进入 prompt）。
function projectStats(stats) {
  if (!stats || typeof stats !== 'object') return null;
  return {
    scope: stats.scope || 'all',
    total: stats.total,
    existing: stats.existing,
    adopted: stats.adopted,
    missing: stats.missing,
    catStar: stats.catStar,
    neuter: stats.neuter,
    adoption: stats.adoption,
    gender: stats.gender,
    month: stats.month,
    breeds: (stats.breeds || []).map((b) => ({ breed: b.breed, count: b.count })),
  };
}

// 搜索结果：只收 http(s)，去重，snippet 截断。
function projectSearchResults(raw) {
  const seen = new Set();
  const out = [];
  for (const item of raw || []) {
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    if (!/^https?:\/\//i.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    let domain = '';
    try {
      domain = new URL(url).hostname;
    } catch (e) {
      continue;
    }
    out.push({
      title: truncate(item.title || domain, 120),
      url,
      domain,
      snippet: truncate(item.snippet || '', 300),
      publishedAt: item.publishedAt || null,
    });
    if (out.length >= 5) break;
  }
  return out;
}

function breedCatalog() {
  const out = [];
  for (const group of BREED_GROUPS) {
    for (const key of Object.keys(group.names)) {
      out.push({ key, zh: group.names[key], group: group.key });
    }
  }
  out.push({ key: null, zh: '未知', group: 'unknown' });
  return out;
}

// catalog 是「当前全部 approved 猫」的紧凑快照（不含 location/photos 原数组）。
function statsDigest(stats) {
  if (!stats) return '';
  const month = stats.month || {};
  const gender = stats.gender || {};
  const neuter = stats.neuter || {};
  return [
    `总猫数 ${stats.total}`,
    `现存 ${stats.existing}`,
    `已领养 ${stats.adopted}`,
    `失踪 ${stats.missing}`,
    `喵星 ${stats.catStar}`,
    `绝育 ${neuter.all ? `${neuter.all.n}/${neuter.all.d}（${neuter.all.rate}%）` : '未知'}`,
    `现存绝育 ${neuter.existing ? `${neuter.existing.n}/${neuter.existing.d}（${neuter.existing.rate}%）` : '未知'}`,
    `公猫 ${gender.male ? gender.male.n : '未知'}`,
    `母猫 ${gender.female ? gender.female.n : '未知'}`,
    `性别未知 ${gender.unknown ? gender.unknown.n : '未知'}`,
    `本月新增 ${month.new || 0}`,
    `本月领养 ${month.adopted || 0}`,
    `本月绝育 ${month.neutered || 0}`,
    `本月失踪 ${month.missing || 0}`,
    `本月喵星 ${month.catStar || 0}`,
  ].join('；');
}

function buildCatalog(catsByTab, stats) {
  const byId = new Map();
  for (const tab of Object.keys(catsByTab || {})) {
    for (const cat of catsByTab[tab] || []) {
      if (!cat || !cat.id) continue;
      if (!byId.has(cat.id)) byId.set(cat.id, cat);
    }
  }
  const cats = [...byId.values()];
  const campusCounts = { xitucheng: 0, shahe: 0 };
  const campusStats = {};
  for (const campus of ['xitucheng', 'shahe']) {
    const list = cats.filter((cat) => cat.campus === campus);
    const missing = list.filter((cat) => cat.isMissing === true).length;
    const catStar = list.filter((cat) => cat.isInCatStar === true).length;
    const neutered = list.filter((cat) => cat.isNeutered === true).length;
    const adopted = list.filter((cat) => cat.isAdopted === true).length;
    const existing = Math.max(0, list.length - missing - catStar);
    const male = list.filter((cat) => cat.sex === 'male').length;
    const female = list.filter((cat) => cat.sex === 'female').length;
    const unknownSex = list.length - male - female;
    campusCounts[campus] = list.length;
    campusStats[campus] = {
      total: list.length,
      existing,
      adopted,
      missing,
      catStar,
      neutered,
      male,
      female,
      unknownSex,
      neuterRate: list.length ? Math.round((neutered / list.length) * 100) : 0,
      existingNeutered: list.filter((cat) => cat.isNeutered === true && cat.isMissing !== true && cat.isInCatStar !== true).length,
    };
  }
  return {
    generatedAt: Date.now(),
    stats: projectStats(stats),
    statsDigest: statsDigest(stats),
    campusCounts,
    campusStats,
    campusRoster: {
      xitucheng: cats.filter((cat) => cat.campus === 'xitucheng').map((cat) => cat.name),
      shahe: cats.filter((cat) => cat.campus === 'shahe').map((cat) => cat.name),
    },
    count: cats.length,
    cats: cats.map((cat) => ({
      id: cat.id,
      name: cat.name,
      campus: cat.campus,
      campusLabel: cat.campus === 'xitucheng' ? '西土城/Xitucheng' : cat.campus === 'shahe' ? '沙河/Shahe' : '',
      sex: cat.sex,
      breed: cat.breed,
      birthYear: cat.birthYear,
      birthMonth: cat.birthMonth,
      isNeutered: cat.isNeutered,
      isAdopted: cat.isAdopted,
      isMissing: cat.isMissing,
      isInCatStar: cat.isInCatStar,
      personalityTags: cat.personalityTags,
      intro: cat.intro,
      likeTotal: cat.likeTotal,
      favoriteTotal: cat.favoriteTotal,
      createdMonth: cat.createdMonth,
      photos: cat.photos,
      relations: cat.relations,
    })),
    breeds: breedCatalog(),
  };
}

module.exports = {
  BREED_GROUPS,
  BREED_KEYS,
  RELATION_ZH,
  monthKey,
  truncate,
  photoStats,
  projectRelation,
  projectCat,
  projectCatList,
  projectComments,
  projectStats,
  statsDigest,
  projectSearchResults,
  breedCatalog,
  buildCatalog,
};
