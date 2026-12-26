# BUPT 校园猫

[![syntax-check](https://github.com/TonyZhang0805/BUPT-Cat/actions/workflows/syntax-check.yml/badge.svg?branch=main)](https://github.com/TonyZhang0805/BUPT-Cat/actions/workflows/syntax-check.yml)

北京邮电大学校园流浪猫档案 + 轻社区。微信小程序（原生）+ 微信云开发。

- 课程：COMP7506A Smart phone apps development（HKU）Group Project
- 演示：2026-11-19（最后一节课）
- 交付：2026-11-30
- 云开发环境：`cloud1-d1gyl87gyfa4f8a64`

## 功能

- **两校区猫列表**：西土城 / 沙河 / 纪念墙 tab，按赞数或创建时间排序，按名字搜索
- **筛选器**：性别 / 品种 / 绝育 / 领养 / 失踪 / 返回喵星多选组合，与搜索、校区叠加
- **猫详情**：封面大图（上传者昵称浮层）、性别图标、品种、出生年月、简介、性格标签（12 个可选，每只最多 4 个）、猫际关系、失踪标签、照片墙（最多 3 行，超出可进入按月分组的照片墙）、点赞（可连点多次）
- **照片墙**：按拍摄月份从今到过去分组，月份可多选筛选，照片可全屏放大；详情页照片最多 3 行，**不论是否超过 3 行**都有「查看全部/展开全部」入口；管理员/创建者可在照片墙点「选择」进入批量删除（逐张勾选/全选/取消全选，未选中时删除不可点，确认后批量删除，普通用户无此入口）；「上传照片」进入独立上传页，可选拍摄月份并一次上传最多 9 张（默认本月，同批共用）；新建猫也可选拍摄月份
- **猫际关系**：朋友 / 父母 / 子女（含未知性别），双向自动推导，详情页关系卡可跳转
- **收藏**：列表/详情星形按钮 + 收藏数；「我的收藏」支持西土城 / 沙河 / 纪念墙切换、搜索、筛选、排序（与首页同一套逻辑），取消即时生效
- **数据看板**：全校 / 西土城 / 沙河；概览、绝育两条进度条、领养、性别比例、本月、品种分布
- **用户搜索**：昵称 / 用户名 / 微信号关键字 + 角色筛选（管理员）
- **评论**：登录后评论（≤200 字），作者/管理员可删；管理员可禁言
- **提交与审批**：普通用户提交新猫 → 进入待审；「我的提交」可搜索/筛选（chips 点击即时切换）、照片提交与审核中心一致按「一次上传」合并（点开看每张「已通过/已驳回/待审」，未通过的可以多选删除，已通过的不可删、不能整组删）、查看待审内容并编辑重新提交（同一条审核；照片单槽位，可更换/删除，删光后可重选一张），待审/被驳回提交可自行删除（删除后管理员审核中心同步消失）；管理员审核中心为扁平列表，支持按类型/用户搜索筛选（类型只有「添加新猫 / 添加照片」两类），同一次批量上传的多张照片合成一条「共 N 张照片」，点进去可多选/全选/放大后批量通过或驳回（未选中的继续待审）；「编辑档案」入口仅管理员可见（v2.12 起普通用户不再对已通过猫提交待审编辑）
- **多用户传图**：任何登录用户可给猫上传照片（客户端先压缩到 ~400KB，服务端兜底 ≤5MB；一次最多 9 张、3 路并发上传，服务端用原子追加 + 乐观锁保证并发下不丢照片）；待审照片只有上传者本人能在详情/照片墙看到「待审」角标，其他人（含管理员）公开页面看不到，管理员只在审核中心审核；管理员设封面 / 删图
- **纪念墙**：喵星猫灰化封面 + 徽标，详情顶部大图黑白、照片墙彩色
- **中英双语**：右上角语言胶囊，系统文案全量翻译，用户内容（猫名/简介/评论/昵称）不翻译
- **登录与入口**：4 个 tab（首页/数据/AI/我的）。未登录时「我的」页标题显示「登录」且底部 tabBar 收起，登录页无返回箭头/无底部 tab；AI/数据 tab 在无 token 时一律回登录页；退出登录直接回登录页
- **权限三级**：`user` < `admin` < `owner`；`location` 仅管理员可见，首个登录者自动成为 owner
- **AI 助手（只读）**：底部第 4 个 tab；一个对话界面、服务端多会话（新建/删除）、SSE 真流式、停止/复制、猫卡引用与联网来源、手动+自动上下文压缩；聊天页返回键常驻（导航栏固定顶部）、输入框支持多行换行、退出重进恢复草稿、空会话自动清理；来源卡片点击复制链接；只读，可答猫档案/两校区/纪念墙/看板统计/关系/公开评论（无昵称）/照片统计/本人收藏点赞；隐私与写操作一律拒答。模型/搜索/阈值/密钥只在云数据库 `ai_config` 配置，改完无需发版；完整方案见 `docs/ai/`。旧 `aiAsk`/`getAiSnapshot` 保留为 legacy

## 演示账号

演示前按此顺序登录，**顺序不能反**：

1. **A（owner）**：微信登录 → 首个登录者自动成为 `owner`。
2. **B（普通用户）**：账号密码注册 → 普通 `user`。

若先登 B 再登 A，B 会抢走 `owner`。环境事实见 `docs/demo/env-notes.md`。

## 怎么跑

1. 用微信开发者工具「导入项目」，选择本目录，AppID 用 `wxb673807e038d01e3`（基础库 3.18.0）。
2. 云开发控制台里建 7 个业务集合：`users` / `cats` / `cat_likes` / `cat_favorites` / `cat_relations` / `comments` / `config`（权限全部设「所有用户不可读写」，读写只走云函数），建议给 `users.openid`、`users.username` 建唯一稀疏索引，并给 `cat_favorites.userId+createdAt`、`cat_relations.aId` / `bId` 建索引。云环境由 `miniprogram/utils/env.js` 选择：开发版 → AI 新环境，体验版/正式版 → 生产。
   - AI 还需 5 个集合：`ai_config` / `ai_sessions` / `ai_messages` / `ai_cache` / `ai_usage`（同样「所有用户不可读写」；建议 `ai_sessions.userId+updatedAt`、`ai_messages.sessionId+seq` 索引）+ 一个 HTTP 云函数 `ai-http`（超时 60s）+ `ai_config.main` 文档（模型/搜索 key 只在控制台填）。
   - 已有环境升级：部署时由开发自动执行 `ensureCollections`（或控制台手动建 `cat_favorites` / `cat_relations`），并确认权限为「所有用户不可读写」。
3. 云函数 `api`：`wechatide -c DeepSeek cloud_fn_deploy --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --path "<项目绝对路径>/cloudfunctions/api" --remote-npm-install`（或在开发者工具里右键「上传并部署」）。
4. 首次初始化：第一个微信登录者会自动成为 owner（同时创建 `config/app` 文档）；之后以 owner 调 `seed` 灌入 10 只种子猫（含 2 只喵星、1 只 `sex=null`）+ 25 条评论（种子猫不预置照片，照片由用户/管理员真实上传）。
5. 重置数据：owner 调 `reset`（清 `cats` / `comments` / `cat_likes` / `cat_favorites` / `cat_relations`，**不重置** `config` 里的照片审核开关；`config.aiEnabled` 为历史字段，AI 常开、前端已无开关）。

## 验证

```bash
# 云函数单测（纯逻辑，不需要云环境）
cd cloudfunctions/api && node --test tests/*.test.js

# AI 后端单测（L1，不联网）
cd cloudfunctions/ai-http && node --test tests/*.test.js

# 双语词典 / key 引用完整性（CI 同款）
node scripts/check-i18n.js

# 云端/客户端品种目录一致性 + 品种双语 key
node scripts/check-breeds.js

# 生成内置图形资源（性别图标 / 占位图）
python3 scripts/gen-assets.py
```

彩排清单见 `docs/demo/acceptance.md`（设计文档 §6 的 9 步演示脚本）。

## 文档

- 设计文档（需求 / 架构 / 数据模型 / 权限 / 验收）：`docs/superpowers/specs/2026-11-17-bupt-cat-design.md`
- v2 PRD / 开发计划 / 验收：`docs/PRD-v2.md`
- v2 演示脚本：`docs/demo/v2-demo-script.md`
- 实施计划：`docs/superpowers/plans/2026-11-17-bupt-cat-plan.md`
- 环境事实与部署确认行为：`docs/demo/env-notes.md`
- 批次部署验证证据：`docs/demo/batch-b.md`
- 项目交接与历史决策：`PROJECT-HANDOFF.md`
- 协作规范：`CONTRIBUTING.md`

## 目录

```
miniprogram/        小程序前端（pages / components / utils / i18n / images）
cloudfunctions/api  唯一云函数（action 路由 + 白名单投影）
scripts/            词典校验、图形资源生成
docs/               设计文档 / 计划 / 演示证据
```
