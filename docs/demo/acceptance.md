# 验收：9 步演示脚本（Task 10 彩排记录）

> 依据设计文档 v1.7 §6。判据逐条打勾，并在 `docs/demo/` 留下截图/录屏。
> 前置：`seed` 已灌入（西土城 5 + 沙河 5，2 只喵星，1 只 `sex=null`，每只 2–3 条评论，赞数已知）。

| # | 操作 | 通过判据 | 模拟器 | 真机 |
|---|---|---|---|---|
| 1 | 打开小程序 | 静默微信登录直接进列表，无登录页 | ☑ (`globalData.user.role = owner`, 直接落在 index) | ☐ |
| 2 | 切西土城 / 沙河 | 各 5 张；9 张有性别图标；`sex=null` 那张**无图标且不占位**；每张含名/赞数/出生年月/绝育/领养 | ☑ (`rehearsal-shahe.jpg`：奶糖无图标不占位) | ☐ |
| 3 | 搜索「橘」 | 只剩名字含「橘」的猫（seed 含「橘座」） | ☑ (`searchJu = ["橘座"]`) | ☐ |
| 4 | 进详情 | 卡片字段全在 + 简介 + 评论 + 照片墙（彩色） | ☑ (`task8-detail.jpg`) | ☐ |
| 5 | 切管理员看同一只猫 | 普通用户 `getCat` **不含 `location`**；管理员含 `location` | ☑ (`anonHasLocation:false` / admin `hasLocation:true`) | ☐ |
| 6 | 连点 3 次赞 | `likeTotal` N → N+3；重进详情仍是 N+3 | ☑ (12 → 15，重新 getCat 仍 15) | ☐ |
| 7 | 普通用户提交新猫 → 管理员审批 | 列表出现新猫；「我的」里状态 待审 → 通过 | ☑ (pending → approved; 待审编辑 pendingEdit → merge) | ☐ |
| 8 | 进纪念墙 | 封面黑白 + 灰色「返回喵星」标签；详情顶部图黑白、照片墙彩色 | ☑ (`rehearsal-memorial.jpg`：阿黑/老黄 灰化 + 已回喵星) | ☐ |
| 9 | 切 EN 逐页抽查 | tab / 详情按钮 / 审批空态各 1；5 个性格标签；1 条 `{n}` 插值；7 个错误码；`i18nMisses.length === 0`；切回「中」恢复 | ☑ (`Xitucheng` / `Most liked` / `About` / `Foodie` / `Upload photo`; misses=0; 用户内容 JSON 全等) | ☐ |

## 第 9 步补充判据

- 切语言前后取**同一只猫名**与**同一条评论**，`JSON.stringify` 比对必须全等（用户内容不翻译）。
- 7 个错误码需各触发 1 次并确认英文：`UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `MUTED` / `VALIDATION` / `CONFLICT` / `AI_NOT_CONFIGURED`。

## 已知的模拟器/环境事实

- 云函数部署需要人工在开发者工具点确认（见 `docs/demo/env-notes.md`）。
- 集合权限与索引需在云开发控制台手点，延后到本 Task 一次性做（见 plan ruling）。
- 真机验证需要 `auto_preview` 扫码，刘海屏 + 安卓各一次。

## 交付物

- 体验版：`upload --upload-version 1.0.0`，设为体验版
- 备用演示视频：真机录屏 1 版
- 截图：本目录 `task*-*.jpg`
