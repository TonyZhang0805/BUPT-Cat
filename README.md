# BUPT 校园猫

北京邮电大学校园流浪猫档案 + 轻社区。微信小程序 + 微信云开发。

- 课程：COMP7506A Smart phone apps development（HKU）Group Project
- 演示：2026-11-19（最后一节课）
- 交付：2026-11-30
- 云开发环境：`cloud1-d1gyl87gyfa4f8a64`

## 当前状态

开发阶段（计划见 `docs/superpowers/plans/`）。设计文档 v1.7 已定稿，按 Task 0→10 推进。

## 演示账号

演示前按此顺序登录，**顺序不能反**：

1. **A（owner）**：微信登录 → 首个登录者自动成为 `owner`。
2. **B（普通用户）**：账号密码注册 → 普通 `user`。

若先登 B 再登 A，B 会抢走 `owner`。环境事实见 `docs/demo/env-notes.md`。

## 怎么跑

1. 用微信开发者工具「导入项目」，选择本目录，AppID 用 `wxb673807e038d01e3`。
2. 云开发环境 ID 已配在 `miniprogram/envList.js` 与 `miniprogram/app.js`。
3. 云函数目录 `cloudfunctions/`，部署时右键「上传并部署：云端安装依赖」。

## 文档

- 设计文档（需求 / 架构 / 数据模型 / 权限 / 验收）：`docs/superpowers/specs/`
- 项目交接与历史决策：`PROJECT-HANDOFF.md`
- 协作规范：`CONTRIBUTING.md`

## 目录

```
miniprogram/        小程序前端
cloudfunctions/     云函数
docs/               设计文档
```
