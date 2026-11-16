# 交付状态报告（2026-11-17 02:15 +08）

## 一句话

BUPT 校园猫 v1 的**功能开发与模拟器验收全部完成**，10 个 PR 全部合并，云函数已部署到 `cloud1-d1gyl87gyfa4f8a64`，种子数据干净（西土城 5 / 沙河 5 / 纪念墙 2）。**剩余 3 件必须 owner 亲手做的事项**见文末。

## 已交付

| Task | 内容 | 证据 |
|---|---|---|
| 0 | 环境预备 + 部署确认行为实测 | `env-notes.md`、PR #3 |
| 1 | 云函数 `api` 骨架（action 路由 / 统一返回体 / 白名单投影 / 鉴权）+ `init` 云函数建 5 集合 | 90 单测、`ping`/`init`/`getConfig` 运行时验证、PR #4 |
| 2a | 中英双语（各 214 key）+ CI 门禁 | `check-i18n.js` RED→GREEN、PR #5 |
| 2b | 自定义导航栏（胶囊避让）+ 语言胶囊 + 列表卡片骨架 | `task2b-zh/en.jpg`、PR #6 |
| 3 | 认证（微信静默登录 / 账号密码注册登录 / 绑定 / 昵称 / owner 认领） | 8 项运行时断言、PR #7 |
| 4 | 种子数据 10 猫 25 评论 + 云函数内上传占位图 | `seed` 返回、PR #8 |
| 5 | 列表（三 tab / 搜索 / 排序）、详情、点赞（可连点） | `task5-list/detail.jpg`、PR #8 |
| 6 | 评论 + 软删 + 禁言 | `MUTED`/解禁运行时验证、PR #8 |
| 7 | 提交 / 编辑待审 / 审批 / 驳回 / 软删猫 / 我的提交 | 7 项运行时断言、`task7-submit/audit.jpg`、PR #8 |
| 8 | 传图 / 设封面 / 删图（封面自动回退） | 6 项运行时断言、`task8-detail.jpg`、PR #8 |
| 9 | 管理页（P2，按计划砍） | — |
| 10 | 彩排：模拟器 9 步全过 + 体验版 1.0.0/1.0.1 + 预览推送 | `acceptance.md`、`rehearsal-*.jpg` |

**质量门**：`node --test` → 90/90；`node scripts/check-i18n.js` → OK（214/214）；CI（syntax + i18n）每个 PR 都通过。

## 本轮抓到的 3 个真 bug（都有单测锁死）

1. `isAdmin(user.role)` 应传 `user` → 管理员审批/编辑/删猫/禁言全部失效
2. `pendingEdit` 从 `null` 写子文档被 Mongo 拒绝（`Cannot create field ... in element {pendingEdit: null}`）→ 改用 `db.command.set()`
3. `reset` 用空 `where` 调 `remove` 被云数据库拒绝 → 改用 `db.command.exists(true)`（**代码已修 + 单测，云端未实测**）

## 已知未完成（诚实标注）

| 项 | 原因 | 影响 |
|---|---|---|
| ~~真机验证（刘海屏 / 安卓标题避让）~~ | ~~需 owner 扫码~~ | **已完成**：owner 2026-11-17 02:18 确认真机无异常 |
| ~~体验版「设为体验版」~~ | ~~需在微信公众平台操作~~ | **已完成**：owner 已把 1.0.1 设为体验版 |
| ~~备用演示视频~~ | ~~需 owner 手机录屏~~ | **已省略**：owner 决定现场直接拿小程序演示 |
| `reset` 云端实测 | 为省一次人工确认未单独部署 | 演示不依赖；`seed` 幂等可恢复数据 |
| 集合权限 / 索引 | 只能控制台手点 | 所有读写走云函数，功能不受影响 |

## 演示 runbook（11-19）

1. 开发者工具打开项目 → 云开发确认环境 `cloud1-d1gyl87gyfa4f8a64`。
2. 演示机登 **A（微信登录 → owner）**，再登 **B（账号 `tony_test01` / `secret123` → user）**，顺序不能反。
3. 按 `docs/demo/acceptance.md` 9 步走；第 9 步切 EN 时确认 `i18nMisses = 0`。
4. 数据被弄乱时：owner 身份调 `seed`（幂等，会重灌 10 猫 25 评论）。
5. 备用：`docs/demo/` 下截图与（待录）视频。
