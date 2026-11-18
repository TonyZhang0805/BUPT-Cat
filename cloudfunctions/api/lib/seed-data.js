'use strict';

const { monthStart } = require('./stats');
const { pair, inverse } = require('./relations');
const { BREED_KEYS } = require('./breeds');

// 性格标签枚举（顺序与 miniprogram/utils/tags.js 的 TAG_DEFS 一致；check-tags 校验两边一致）
const TAG_KEYS = ['friendly', 'clingy', 'aloof', 'shy', 'fearful', 'gentle', 'nervous', 'grumpy', 'playful', 'lazy', 'curious', 'foodie'];
const SEED_CAMPUS_COUNT = 5;
const CAMPUSES = ['xitucheng', 'shahe'];

const DAY_MS = 24 * 60 * 60 * 1000;

// 10 只：9 只有 sex、1 只沙河 sex=null；2 只喵星；likeTotal 一律 0（点赞必须来自真实 cat_likes 记录）
// v2：补 breed / isMissing / 四个时间戳 / favoriteTotal（PRD §4.4 期望值：
// 总数 10、现存 7、领养 1、失踪 1、喵星 2、绝育全部 6/现存 4、性别 5/4/1）。
const CAT_SEEDS = [
  {
    id: 1,
    name: '橘座',
    campus: 'xitucheng',
    birthYear: 2021,
    birthMonth: 5,
    sex: 'male',
    breed: 'orange',
    intro: '西土城食堂门口的常驻橘猫，见人就蹭腿要吃的，体重常年第一。',
    tags: ['foodie', 'friendly'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    location: '西土城 · 学生食堂东门口',
    likeTotal: 0,
  },
  {
    id: 2,
    name: '小灰',
    campus: 'xitucheng',
    birthYear: 2022,
    birthMonth: 9,
    sex: 'female',
    breed: 'british_silver',
    intro: '胆子很小，会在草丛里观察你很久，但只要放下猫粮就会靠近。',
    tags: ['shy', 'nervous'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    location: '西土城 · 三号楼下草丛',
    likeTotal: 0,
  },
  {
    id: 3,
    name: '三花',
    campus: 'xitucheng',
    birthYear: 2020,
    birthMonth: 3,
    sex: 'female',
    breed: 'calico',
    intro: '资历最老的三花，图书馆后面的台阶是她的地盘。',
    tags: ['gentle'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    location: '西土城 · 图书馆后台阶',
    likeTotal: 0,
  },
  {
    id: 4,
    name: '大白',
    campus: 'xitucheng',
    birthYear: 2021,
    birthMonth: 11,
    sex: 'male',
    breed: 'white',
    intro: '一身白毛，最爱在操场边晒太阳，被摸会发出很大的呼噜声。',
    tags: ['friendly'],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    location: '西土城 · 操场看台',
    likeTotal: 0,
  },
  {
    id: 5,
    name: '煤球',
    campus: 'xitucheng',
    birthYear: 2023,
    birthMonth: 1,
    sex: 'male',
    breed: 'black',
    intro: '全黑的短毛小猫，眼睛在夜里会反光，喜欢追落叶。',
    tags: ['nervous', 'shy'],
    isNeutered: false,
    isAdopted: true,
    isInCatStar: false,
    isMissing: false,
    location: '西土城 · 教学楼连廊',
    likeTotal: 0,
  },
  {
    id: 6,
    name: '团子',
    campus: 'shahe',
    birthYear: 2021,
    birthMonth: 6,
    sex: 'female',
    breed: 'mixed',
    intro: '沙河食堂的圆滚滚代表，会坐在门口帮阿姨"迎宾"。',
    tags: ['foodie', 'friendly'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    location: '沙河 · 一食堂门口',
    likeTotal: 0,
  },
  {
    id: 7,
    name: '小叮当',
    campus: 'shahe',
    birthYear: 2022,
    birthMonth: 4,
    sex: 'male',
    breed: 'american_tabby',
    intro: '脖子上有像铃铛的白毛，喜欢跳到共享单车上睡觉。',
    tags: ['friendly', 'foodie'],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: true, // v2：失踪演示数据（看板「现存」排除它）
    location: '沙河 · 图书馆自行车棚',
    likeTotal: 0,
  },
  {
    id: 8,
    name: '奶糖',
    campus: 'shahe',
    birthYear: 2020,
    birthMonth: 8,
    sex: null,
    breed: null, // 未知品种：不展示、不统计
    intro: '性格温和的浅色猫，性别还没能确认，欢迎同学补充观察。',
    tags: ['gentle', 'shy'],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    isMissing: false,
    location: '沙河 · 实验楼后花园',
    likeTotal: 0,
  },
  {
    id: 9,
    name: '老黄',
    campus: 'shahe',
    birthYear: 2016,
    birthMonth: 2,
    sex: 'male',
    breed: 'orange',
    intro: '陪伴了沙河很多年的老猫，2024 年冬天安静地回了喵星。',
    tags: ['gentle', 'friendly'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: true,
    isMissing: false,
    location: '沙河 · 老宿舍楼下',
    likeTotal: 0,
  },
  {
    id: 10,
    name: '阿黑',
    campus: 'shahe',
    birthYear: 2018,
    birthMonth: 7,
    sex: 'female',
    breed: 'black',
    intro: '曾经的学生会"编外成员"，2025 年春天回了喵星，纪念墙留个位置。',
    tags: ['nervous'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: true,
    isMissing: false,
    location: '沙河 · 大礼堂侧门',
    likeTotal: 0,
  },
];

// v2 种子关系（3–4 条）：{a,b,type} —— type 是 b 相对 a 的关系（PRD §4.3 / §5.3）。
// 这里只挑 a<b 或朋友（对称）的组合，避免 seed 构建时再做方向换算。
//   小灰(2) 的页面上：三花(3) 是「妈妈」
//   橘座(1) ↔ 团子(6)：朋友（跨校区）
//   大白(4) 的页面上：小叮当(7) 是「儿子」（7 的页面自动推导出 4 是「爸爸」）
//   老黄(9) ↔ 阿黑(10)：朋友
const RELATION_SEEDS = [
  { a: 2, b: 3, type: 'mother' },
  { a: 1, b: 6, type: 'friend' },
  { a: 4, b: 7, type: 'son' },
  { a: 9, b: 10, type: 'friend' },
];

// 当月内的一个时间点（0 ≤ fraction ≤ 1）：保证种子数据的「本月」事件有数，
// 又不会因为 seed 恰好跑在月初而落到上个月。
function recentInMonth(now, fraction) {
  const start = monthStart(now);
  const span = Math.max(0, now - start);
  return start + Math.floor(span * fraction);
}

// 种子猫不预置任何照片：详情页照片区应显示「暂无照片」，封面回退到本地占位图。
// 之前用云存储占位图当「照片」，会在照片格子里露出一张假的照片（owner 反馈）。
function buildSeedCats({ owner, now }) {
  const ts = now || Date.now();
  const thisMonth = {
    adoptedAt: recentInMonth(ts, 0.5),
    neuteredAt: recentInMonth(ts, 0.6),
    missingAt: recentInMonth(ts, 0.7),
  };
  // 喵星时间放到上上个月：本月「喵星」事件保持 0（PRD §4.4 期望），同时历史仍有时间戳
  const catStarAt = monthStart(ts) - 90 * DAY_MS;

  return CAT_SEEDS.map((seed) => {
    const isMissing = seed.isMissing === true;
    const neuteredAt = seed.isNeutered
      ? seed.isInCatStar
        ? monthStart(ts) - 120 * DAY_MS
        : thisMonth.neuteredAt
      : null;
    return {
      _id: `seed-cat-${seed.id}`,
      name: seed.name,
      campus: seed.campus,
      birthYear: seed.birthYear,
      birthMonth: seed.birthMonth,
      intro: seed.intro,
      breed: seed.breed,
      photos: [],
      coverPhotoId: null,
      isNeutered: seed.isNeutered,
      isAdopted: seed.isAdopted,
      isInCatStar: seed.isInCatStar,
      isMissing,
      sex: seed.sex,
      personalityTags: seed.tags.slice(),
      location: seed.location,
      likeTotal: seed.likeTotal,
      favoriteTotal: 0,
      adoptedAt: seed.isAdopted ? thisMonth.adoptedAt : null,
      neuteredAt,
      missingAt: isMissing ? thisMonth.missingAt : null,
      catStarAt: seed.isInCatStar ? catStarAt : null,
      status: 'approved',
      rejectReason: null,
      deleted: false,
      submittedBy: owner._id,
      createdAt: ts + seed.id * 1000,
      updatedAt: ts + seed.id * 1000,
      seeded: true,
    };
  });
}

// 种子关系：固定 _id，可重复 seed（先按 seeded:true 清掉旧关系再插入）
function buildSeedRelations({ owner, now }) {
  const ts = now || Date.now();
  const createdBy = owner && owner._id ? owner._id : null;
  const byId = new Map(CAT_SEEDS.map((seed) => [`seed-cat-${seed.id}`, seed]));
  return RELATION_SEEDS.map((seed, index) => {
    const p = pair(`seed-cat-${seed.a}`, `seed-cat-${seed.b}`);
    const a = byId.get(p.aId);
    return {
      _id: `${p.aId}_${p.bId}`,
      aId: p.aId,
      bId: p.bId,
      type: seed.type,
      inverseType: inverse(seed.type, a ? a.sex : null),
      createdAt: ts + index * 1000,
      updatedAt: ts + index * 1000,
      createdBy,
      seeded: true,
    };
  });
}

const COMMENT_POOL = [
  { nickname: '小鱼干', content: '上周去喂过，吃得很香！' },
  { nickname: '铲屎官_0002', content: '拍得真好，这只我认识。' },
  { nickname: '路过同学', content: '今天也在老地方看到它了。' },
  { nickname: '猫协志愿者', content: '已经登记在册，定期有人投喂。' },
  { nickname: '夜跑的人', content: '晚上路过会跟我走一段路。' },
];

function buildSeedComments({ cats, owner, now }) {
  const ts = now || Date.now();
  const comments = [];
  cats.forEach((cat, index) => {
    const count = index % 2 === 0 ? 2 : 3; // 2–3 条
    for (let i = 0; i < count; i += 1) {
      const pick = COMMENT_POOL[(index + i) % COMMENT_POOL.length];
      comments.push({
        _id: `seed-comment-${index + 1}-${i + 1}`,
        catId: cat._id,
        userId: `seed-user-${((index + i) % 3) + 1}`,
        nickname: pick.nickname,
        content: pick.content,
        deleted: false,
        createdAt: ts + index * 1000 + i,
        seeded: true,
      });
    }
  });
  return comments;
}

module.exports = {
  TAG_KEYS,
  SEED_CAMPUS_COUNT,
  CAMPUSES,
  CAT_SEEDS,
  RELATION_SEEDS,
  BREED_KEYS,
  buildSeedCats,
  buildSeedRelations,
  buildSeedComments,
  recentInMonth,
};
