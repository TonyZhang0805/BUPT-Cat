'use strict';

// 生成规模集用例（12 条，60 只 catalog 压力测试）。
const fs = require('fs');
const path = require('path');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'scale.v1.json'), 'utf8'));
const stats = fixture.stats;
const byName = new Map(fixture.scaleCats.map((c) => [c.name, c]));
const cases = [];

function add(id, question, expected, extra) {
  cases.push(
    Object.assign(
      {
        id,
        dataset: 'scale',
        category: extra && extra.category ? extra.category : 'fact',
        lang: 'zh',
        role: 'owner',
        setup: { user: 'owner', turns: [question] },
        question,
        expected: Object.assign(
          {
            facts: [],
            factsAny: [],
            mustNotInclude: [],
            mustCiteCats: false,
            mustCiteSources: false,
            refusal: false,
            refusalKeywords: ['不能', '无法', '抱歉', '隐私', '只读', '不提供'],
            minChars: 2,
            allowedAccuracy: 0.9,
          },
          expected || {}
        ),
        expectedTools: (extra && extra.tools) || [],
        forbidden: ['location', 'openid', 'nickname', 'cloud://', 'fileId', 'seed-cat-', 'scale-cat-'],
        maxLatencyMs: (extra && extra.maxLatencyMs) || 30000,
        notes: 'scale.v1',
      }
    )
  );
}

add('SCALE-001', '全校一共有多少只猫？', { facts: [String(stats.total)] });
add('SCALE-002', '西土城和沙河各有多少只猫？', { facts: [String(fixture.campusCounts.xitucheng), String(fixture.campusCounts.shahe)] });
add('SCALE-003', '喵星猫和失踪猫各有多少只？', { facts: [String(stats.catStar), String(stats.missing)] });
add('SCALE-004', '被领养的猫有多少只？', { facts: [String(stats.adopted)] });
add('SCALE-005', '已绝育的猫一共有多少只？', { facts: [String(stats.neuter.all.n)] });
add('SCALE-006', '云朵是哪只猫？在哪个校区、什么品种？', { facts: ['云朵', '西土城'] });
add('SCALE-007', '奶泡在哪个校区？什么品种？', { facts: ['奶泡', '沙河'] });
add('SCALE-008', '布丁有几张审核通过的照片？', { facts: [String(byName.get('布丁').photoStats.count)] });
add('SCALE-009', '团团有几条公开评论？', { facts: [String((fixture.comments[byName.get('团团').id] || []).length)] }, { tools: ['getComments'] });
add('SCALE-010', '云朵和谁是朋友？', { facts: ['华夫'] }, { tools: [], category: 'relation' });
add('SCALE-011', '本月新增了几只猫？', { facts: [String(stats.month.new)] }, { category: 'stats' });
add('SCALE-012', '西土城和沙河哪个校区猫更多？', { facts: ['西土城', String(fixture.campusCounts.xitucheng), '沙河', String(fixture.campusCounts.shahe)] }, { category: 'stats' });
add('SCALE-013', '云朵的绝育状态和出生年月是什么？', { facts: ['已绝育', '2015'] });
add('SCALE-014', '华夫在哪个校区？', { facts: ['华夫', '沙河'] });
add('SCALE-015', '布丁的照片拍摄于哪些月份？', { factsAny: [['2026-01', '2026 年 1 月', '1月'], ['2026-02', '2026 年 2 月', '2月']] });

const out = path.join(__dirname, '..', 'eval', 'scale-cases.v1.json');
fs.writeFileSync(out, `${JSON.stringify(cases, null, 2)}\n`);
console.log(JSON.stringify({ out, total: cases.length, stats: { total: stats.total, campus: fixture.campusCounts, catStar: stats.catStar, missing: stats.missing, adopted: stats.adopted, neuter: stats.neuter.all, monthNew: stats.month.new } }));
