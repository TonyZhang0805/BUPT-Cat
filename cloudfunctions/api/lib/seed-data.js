'use strict';

const TAG_KEYS = ['gentle', 'nervous', 'friendly', 'shy', 'foodie'];
const SEED_CAMPUS_COUNT = 5;
const CAMPUSES = ['xitucheng', 'shahe'];

// 10 只：9 只有 sex、1 只沙河 sex=null；2 只喵星；likeTotal 含并列（12/12、3/3）
const CAT_SEEDS = [
  {
    id: 1,
    name: '橘座',
    campus: 'xitucheng',
    birthYear: 2021,
    birthMonth: 5,
    sex: 'male',
    intro: '西土城食堂门口的常驻橘猫，见人就蹭腿要吃的，体重常年第一。',
    tags: ['foodie', 'friendly'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    location: '西土城 · 学生食堂东门口',
    likeTotal: 12,
    cover: true,
  },
  {
    id: 2,
    name: '小灰',
    campus: 'xitucheng',
    birthYear: 2022,
    birthMonth: 9,
    sex: 'female',
    intro: '胆子很小，会在草丛里观察你很久，但只要放下猫粮就会靠近。',
    tags: ['shy', 'nervous'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    location: '西土城 · 三号楼下草丛',
    likeTotal: 7,
    cover: false,
  },
  {
    id: 3,
    name: '三花',
    campus: 'xitucheng',
    birthYear: 2020,
    birthMonth: 3,
    sex: 'female',
    intro: '资历最老的三花，图书馆后面的台阶是她的地盘。',
    tags: ['gentle'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    location: '西土城 · 图书馆后台阶',
    likeTotal: 12,
    cover: true,
  },
  {
    id: 4,
    name: '大白',
    campus: 'xitucheng',
    birthYear: 2021,
    birthMonth: 11,
    sex: 'male',
    intro: '一身白毛，最爱在操场边晒太阳，被摸会发出很大的呼噜声。',
    tags: ['friendly'],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    location: '西土城 · 操场看台',
    likeTotal: 5,
    cover: true,
  },
  {
    id: 5,
    name: '煤球',
    campus: 'xitucheng',
    birthYear: 2023,
    birthMonth: 1,
    sex: 'male',
    intro: '全黑的短毛小猫，眼睛在夜里会反光，喜欢追落叶。',
    tags: ['nervous', 'shy'],
    isNeutered: false,
    isAdopted: true,
    isInCatStar: false,
    location: '西土城 · 教学楼连廊',
    likeTotal: 3,
    cover: false,
  },
  {
    id: 6,
    name: '团子',
    campus: 'shahe',
    birthYear: 2021,
    birthMonth: 6,
    sex: 'female',
    intro: '沙河食堂的圆滚滚代表，会坐在门口帮阿姨"迎宾"。',
    tags: ['foodie', 'friendly'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: false,
    location: '沙河 · 一食堂门口',
    likeTotal: 9,
    cover: true,
  },
  {
    id: 7,
    name: '小叮当',
    campus: 'shahe',
    birthYear: 2022,
    birthMonth: 4,
    sex: 'male',
    intro: '脖子上有像铃铛的白毛，喜欢跳到共享单车上睡觉。',
    tags: ['friendly', 'foodie'],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    location: '沙河 · 图书馆自行车棚',
    likeTotal: 3,
    cover: true,
  },
  {
    id: 8,
    name: '奶糖',
    campus: 'shahe',
    birthYear: 2020,
    birthMonth: 8,
    sex: null,
    intro: '性格温和的浅色猫，性别还没能确认，欢迎同学补充观察。',
    tags: ['gentle', 'shy'],
    isNeutered: false,
    isAdopted: false,
    isInCatStar: false,
    location: '沙河 · 实验楼后花园',
    likeTotal: 4,
    cover: true,
  },
  {
    id: 9,
    name: '老黄',
    campus: 'shahe',
    birthYear: 2016,
    birthMonth: 2,
    sex: 'male',
    intro: '陪伴了沙河很多年的老猫，2024 年冬天安静地回了喵星。',
    tags: ['gentle', 'friendly'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: true,
    location: '沙河 · 老宿舍楼下',
    likeTotal: 21,
    cover: true,
  },
  {
    id: 10,
    name: '阿黑',
    campus: 'shahe',
    birthYear: 2018,
    birthMonth: 7,
    sex: 'female',
    intro: '曾经的学生会"编外成员"，2025 年春天回了喵星，纪念墙留个位置。',
    tags: ['nervous'],
    isNeutered: true,
    isAdopted: false,
    isInCatStar: true,
    location: '沙河 · 大礼堂侧门',
    likeTotal: 14,
    cover: false,
  },
];

const COMMENT_POOL = [
  { nickname: '小鱼干', content: '上周去喂过，吃得很香！' },
  { nickname: '铲屎官_0002', content: '拍得真好，这只我认识。' },
  { nickname: '路过同学', content: '今天也在老地方看到它了。' },
  { nickname: '猫协志愿者', content: '已经登记在册，定期有人投喂。' },
  { nickname: '夜跑的人', content: '晚上路过会跟我走一段路。' },
];

function makePhoto(catSeed, fileId, owner) {
  return {
    photoId: `seed-photo-${catSeed.id}-1`,
    fileId,
    uploaderId: owner._id,
    uploaderNickname: owner.nicknameSet ? owner.nickname : null,
    status: 'approved',
    createdAt: 1700000000000 + catSeed.id * 1000,
  };
}

function buildSeedCats({ fileId, owner, now }) {
  const ts = now || Date.now();
  return CAT_SEEDS.map((seed) => {
    const photo = makePhoto(seed, fileId, owner);
    return {
      _id: `seed-cat-${seed.id}`,
      name: seed.name,
      campus: seed.campus,
      birthYear: seed.birthYear,
      birthMonth: seed.birthMonth,
      intro: seed.intro,
      photos: [photo],
      coverPhotoId: seed.cover ? photo.photoId : null,
      isNeutered: seed.isNeutered,
      isAdopted: seed.isAdopted,
      isInCatStar: seed.isInCatStar,
      sex: seed.sex,
      personalityTags: seed.tags.slice(),
      location: seed.location,
      likeTotal: seed.likeTotal,
      status: 'approved',
      rejectReason: null,
      pendingEdit: null,
      deleted: false,
      submittedBy: owner._id,
      createdAt: ts + seed.id * 1000,
      updatedAt: ts + seed.id * 1000,
      seeded: true,
    };
  });
}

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
  buildSeedCats,
  buildSeedComments,
};
