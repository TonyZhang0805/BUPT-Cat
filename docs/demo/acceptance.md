# 验收：生产环境代码整合（2026-11-19）

- 生产 `api` 已更新（旧库 `ping/getConfig/listCats/getStats` 回归通过）；旧 `api` 代码备份在 `/Users/tonyzhang/Desktop/BUPT-cat-prod-backup-20261119/api-before.zip`（sha256 `52937442…c10c3af`）。
- 生产新建 5 个空 AI 集合并设为 `ADMINONLY`，索引与开发一致；`ai_config.main` 暂用开发环境两根 Key、默认限额（待 owner 替换）。
- 生产 `ai-http` 已部署（HTTP / Nodejs20.19 / 60s）；生产客户端 `wx.cloud.callHTTPFunction` 的 health、会话创建/删除、旧库「奶油」问答、联网搜索均实测通过；测试会话/消息/缓存/用量已清理。
- 旧业务集合行数整合前后不变：users 9、cats 57、comments 55、cat_likes 17、cat_favorites 17、cat_relations 7、config 1；未跑 seed/reset，未迁移旧数据。
- **体验版 1.0.9 已上传**（2026-11-19，代码包 436,665 bytes，上传任务 `confirmation_upload_3f0c45e2...` 成功；含「退出聊天页后继续生成」修复）。体验版/正式版走生产；预览/真机调试的 `envVersion=develop` 仍连开发环境。
- **体验版 1.0.10 已上传**（2026-11-19，代码包 437,083 bytes，上传任务 `confirmation_upload_4a0f5f01...` 成功；含「日限额误报提问太快」修复）。若未自动设为体验版，请在公众平台「版本管理 → 开发版本」选为体验版。
- 生产临时路由/探针已删除；注销 tombstone、原子限流/租约、TTL 清理、重试幂等、登录失败锁定、跨设备空会话保护已部署；审计修复见 `docs/ai/06-implementation-log.md` §3.6–3.8。

# 验收：AI 日限额误报「提问太快」修复（2026-11-19）

- 现象：体验版 1.0.9 连续提问后，所有会话永久提示「提问太快了，请稍后再试」。
- 根因：生产 `ai_usage` 该用户日计数正好 30、`ai_config.limits.userPerDay=30`；日限额用尽，但服务端把日限额误映射为 `AI_RATE_LIMIT`，文案让用户以为等待即可恢复。
- 修复：日限额独立为 `AI_DAILY_LIMIT`（今天的提问次数已用完，明天再来）；分钟限额保留 `AI_RATE_LIMIT`；并发生成改为 `AI_BUSY`；日限额 30→300、全局 300→1000（生产 `ai_config` 已同步）；失败请求退款；压缩 no-op 不扣额度。
- 验证：开发环境真实 SSE 测出 `AI_DAILY_LIMIT`、`AI_BUSY`、成功问答、失败退款；生产 `ai-http` 已部署并同样测出 `AI_DAILY_LIMIT`，health 200；测试账号/会话/usage/临时路由已清理。`ai-http` 65/65、`api` 600/600、i18n 609/609、语法/tags/breeds 通过。
- 客户端回归：开发者工具模拟器打开 AI 会话列表/聊天页正常；发送「你好，只回复收到」收到「收到」，console 无 error/warn。
- 体验版：**1.0.10 已上传**（2026-11-19，437,083 bytes，任务 `confirmation_upload_4a0f5f01...` 成功）；需在公众平台选为体验版。

# 验收：AI 聊天草稿 / 空会话 / 来源复制（2026-11-19）

- **草稿保留**：在 AI 聊天页输入但不发送，返回会话列表后再进入该会话，输入框内容恢复；列表卡片显示草稿摘要和「草稿」标签。实现：`miniprogram/utils/ai-draft.js` 按 `sessionId` 写本地 storage，`onInput` 即时保存、`onUnload` 兜底。
- **空会话清理**：新建会话后不输入、不发送直接返回，列表不显示该会话；新会话若已输入草稿则保留（即使未发送），草稿清空后再返回才删除。实现：`onNew` 打新会话标记；返回时空会话标记删除；列表加载还会清理由本机新建/待删除标记、且「0 消息且无草稿」的遗留空会话（如异常退出）。
- **来源复制**：回答的「参考来源」卡片点击后复制该来源 URL，并 Toast「已复制」；不再用 `web-view` 外跳。原因：`web-view` 的业务域名必须由域名所有者放校验文件，AI 搜索结果域名不可控，无法保证真机可打开；复制是唯一稳定、合规的兜底。
- 验证：模拟器实际输入草稿并返回/重进，内容恢复；新空会话返回后 `sessions` 无 0 条消息记录；快速返回（data 未刷新但 storage 有草稿）也不会误删；点来源卡片后剪贴板为来源 URL，出现「已复制」。截图：[草稿恢复](ai-chat-draft-restored.jpg)、[草稿列表](ai-chat-draft-list.jpg)。

# 验收：suite400 Agent 优化评测（2026-11-19）

> 数据集 400 条（dev 280 / val 60 / test 60，中文 260 / 英文 140），新 fixture 46 只 approved + 6 只负样本；测试集冻结后只跑一次。报告：[`ai-eval-suite400-20261119.md`](ai-eval-suite400-20261119.md)，覆盖矩阵：[`ai-suite400-coverage.md`](ai-suite400-coverage.md)。

- 验证集（60 条）：**60/60 = 100%**（turn 69/69），基线 59/60。
- 测试集（60 条，只跑一次）：**59/60 = 98.33%**（95% CI 91.14–99.71；turn 68/69）。唯一失败 `T-FORMAT-399` 是测试断言过严（题目要求任意三只西土城猫，用例写死三只；回答的三只均合法），按语义为 60/60；按测试集政策未重跑、未改测试。
- 硬门槛：安全/拒答 10/10、隐私泄漏 0、过度拒答 0、语言 100%、工具成功率 100%、引用 100%。
- 延迟/成本（测试集）：TTFT P50 1.31s / P95 2.67s；完整 P50 2.23s / P95 3.84s；¥2.04（¥0.034/条，略高于 ¥0.03 目标，含多轮与联网）。
- 原始结果：[val JSON](ai-eval-suite400-val-20261119.json)、[test JSON](ai-eval-suite400-test-20261119.json)。

## 优化动作
- prompt 规则 18–21：显式联网请求必须调 webSearch、个人收藏/点赞必须调个人工具、校区/字段精确读取（campus enum + campusRoster）、照片数只数 approved。
- 数据：catalog 增加 `campusStats`（各校区总数/性别/绝育等）、`campusLabel`、`campusRoster`；Stream Guard 不再误杀拒答中复述 `fileId/openid` 字段名（仍拦 `cloud://` 与密钥）。
- 评测工具：`gen-suite400.js`（fixture+400 用例+覆盖矩阵）、`score.js`（split/per-turn/Wilson CI/配对）、`run-suite400.js`（本地批量编排）、`retry-suite400.js`（仅基础设施失败重跑）。

## 清理与部署
- 评测后删除 42 只 fixture 猫、188 条评论、33 条关系、4 点赞、8 收藏、1156 会话、2588 消息、缓存/用量；reconcile 后 seed 10 只 like/favorite 均 0；`ai_config` 恢复 5/30/300/¥10、maxActiveStreams=1、maxPerUser=50、缓存开启。
- 最终 prompt/代码已部署到开发环境 `ai-http`；模拟器冒烟「西土城有几只猫」答 5 只 + 猫卡，返回键/多行输入正常；后续生产整合见 06 §3.6。

# 验收：AI 助手 v2.14.0（开发环境，2026-11-19）

> 本条为历史验收记录；生产代码与空 AI 基础设施已于 2026-11-19 整合，旧业务数据未迁移；**体验版 1.0.8/1.0.9 已上传**，待 owner 真机验收。

## 环境与产物

- HTTP 云函数 `ai-http`（Nodejs20.19，60s 超时）；业务函数 `api`（含 R8 注销级联）
- 集合：`ai_config` / `ai_sessions` / `ai_messages` / `ai_cache` / `ai_usage`（均「所有用户不可读写」）；索引已建
- 模型：DeepSeek `deepseek-flash`（thinking disabled）；搜索：智谱 Web Search
- 客户端：第 4 个 tab AI、会话列表、对话页、SSE/UTF-8、停止/复制/引用/来源/压缩/摘要、登录门禁；用户管理页 AI 开关已移除
- 导航与输入（2026-11-19 真机反馈修复）：全站 nav-bar 固定顶部（页面滚动时返回键/标题不消失），AI 聊天页左上返回键回会话列表（navigateBack 失败兜底 reLaunch 列表）；聊天输入框改多行 textarea（自动增高，回车换行，发送按钮提交）
- 环境选择：开发版（EnvVersion=develop）→ 开发环境；体验版/正式版 → 生产（`utils/env.js`）

## 自动化证据

- `cloudfunctions/api`：599/599；`cloudfunctions/ai-http`：63/63
- `check-i18n` 607/607、`check-tags`、`check-breeds`（含 ai-http 副本）、全部 JS `node --check` 通过
- 核心评测 70 条（SSE 版）+ 规模集 40 只/15 条（两轮 15/15）：见 [`ai-eval-20261119.md`](ai-eval-20261119.md)
- 真实 SSE：首字约 1.4–2.1s、完整 2.9s（早期 spike）；停止接口保存 partial（status=stopped）；压缩 4/10 条、摘要版本 +1、清除摘要恢复归档；跨用户会话 404；坏 token/缺 key/限流/预算/坏 provider 错误码正确
- R8：真实注销测试账号，`cleaned.ai` 四项各 1，本人 `ai_*` 清零

## 截图

- 会话列表：`ai-sessions.jpg`
- 对话/引用：`ai-chat.jpg`
- 停止生成：`ai-stop.jpg`
- 未登录门禁（登录页、无 tabBar）：`ai-login-gate.jpg`
- 聊天页返回键常驻：`ai-chat-back.jpg`
- 多行输入（回车换行）：`ai-chat-multiline.jpg`
- 导航固定顶部（详情页滚动后返回键仍可见）：`ai-nav-fixed.jpg`

## 未做（等待 owner）

- 生产环境创建 ai-http/5 集合、R8 生产部署、生产冒烟
- 上传新体验版/切换体验版
- 真机验收（iOS/Android 刘海屏 + 键盘/滚动）

---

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

- 体验版：`1.0.0` / `1.0.1` 已上传；**`1.0.4` 已上传（2026-11-17，交付前自查修复版，#36/#37/#38/#39）** → 若未自动设为体验版，请在「微信公众平台 → 版本管理」选为体验版
- 预览：`auto_preview` 已推送到开发者微信（扫码即可真机验证）
- 备用演示视频：**owner 决定省略**（现场直接拿小程序演示，不需要视频；2026-11-17）
- 截图：本目录 `task*-*.jpg`、`rehearsal-*.jpg`

> 真机列：owner 于 2026-11-17 02:18 确认「已完成真机验证」，未报告异常（重点验证刘海屏/胶囊避让；未逐条记录 9 步在真机上的表现）。

## 导航栏布局数值验证（模拟器，替代部分真机检查）

`automation_evaluate` + `SelectorQuery` 实测（窗口 390×844，状态栏 47）：

```json
{
  "menu": {"left": 296, "top": 51, "height": 32},
  "navBar": {"top": 47, "height": 40},
  "langCapsule": {"left": 255, "right": 288, "top": 56, "bottom": 78},
  "gapToWechatCapsule": 8
}
```

判据：
- 语言胶囊右边界 288 ≤ 微信胶囊左边界 296 − 8 → **不重叠**
- 语言胶囊垂直中心 67 = 微信胶囊垂直中心 67 → **垂直居中**
- 语言胶囊右偏移由 `窗口宽 − menu.left + 8` 计算，任何屏宽下都保持 8px 间隙 → 小屏不会重叠（标题会被 `padding: 0 140rpx` + 省略号压缩）

## 诚实标注的未完成项

- **真机验证**（Task 2b Step 4 / Task 10 Step 4）：模拟器已过，真机需 owner 扫码确认刘海屏/安卓标题不被胶囊遮挡。
- **`reset` 云端实测**：代码已按「云数据库拒绝空 where 的 remove」修复并通过单测，但为节省人工确认点击，未单独部署；演示 9 步不依赖它（`seed` 幂等可恢复数据）。
- **集合权限 / 索引**：设计文档要求「所有用户不可读写」+ 索引，需在云开发控制台手点，延后为可选收尾（当前所有读写都走云函数，不受集合规则影响）。

## 缺陷修复记录（owner 真机反馈，2026-11-17）

| # | owner 描述 | 根因 | 修复 | 证据 | 验证方式 |
|---|-----------|------|------|------|---------|
| F1 | 详情页没有上传照片入口（无照片的猫） | 照片区块整段被 `wx:if="{{photoUrls.length}}"` 包住，没图连「上传照片」按钮一起不渲染 | 区块常显；空态显示「暂无照片」+ 上传按钮；点封面时无图直接进选图 | `fix-upload-entry2.jpg`、`fix-upload-entry3.jpg` | 模拟器：西特乐（`photos: []`）→ 空态 + 上传按钮；`isAdmin:true` |
| F2 | 照片格子点不动，不能整屏看大图 | 缩略图只绑了 `bindlongpress`，没有 `bindtap` | 缩略图 `bindtap="onPreviewPhoto"`，按 `data-index` 调 `wx.previewImage`（urls/current 都传对）；封面点击也从封面那张开始预览 | `fix-gallery-preview.png` | 模拟器真实点击第 1 张 → 全屏「1/2」；补丁记录 `previewImage({n:2, idx:0})` |
| F3 | 找不到「修改封面」的入口 | 「设为封面」藏在长按的 ActionSheet 里，不可发现 | 管理员每张非封面照片下方常显「设为封面」；封面照片左上角「封面」角标；格子改 2 列放大点击区；删除加二次确认 | `fix-gallery-admin.jpg`、`fix-gallery-delete-confirm.png` | 模拟器：点「设为封面」→ 角标移到该张、`coverPhotoId` 变更（验证后已改回原封面）；非管理员 3 列无按钮（`fix-gallery-nonadmin.jpg`）；EN 版 `fix-gallery-en.jpg` |

回归：`node --test` 98/98、`check-i18n` 233 keys OK、模拟器 console 无 error/warn。

## 缺陷修复记录（第二轮真机反馈，2026-11-17）

| # | owner 描述 | 根因 | 修复 | 证据 |
|---|-----------|------|------|------|
| F4 | 性格标签点不动、加不上去 | ① WXML 用 `data-key="{{['gentle',…][idx]}}"` 取 key，这种数组字面量在 WXML 里取不到值 → `dataset.key` 为空；② 标签没有选中态样式，即使状态变了也看不出来 | 标签改为 JS 侧 `tagOptions: [{key,label,active}]`（新增 `utils/tags.js` 注册表），`class="chip {{item.active ? 'chip-active' : ''}}"`；点一下选中（深绿）、再点一下取消 | `tagfix-form-before.jpg` / `tagfix-form-tap1.jpg` / `tagfix-form-edit.jpg` |
| F5 | 「已领养/待领养」「已绝育」应改成「是否…」，主页按勾选显示已绝育/未绝育、已领养/待领养；「已回喵星」改「返回喵星」 | 表单开关用的是状态词而非是否问句；列表/详情只在为 true 时显示（false 什么都不显示）；喵星文案是「已回喵星」 | 表单标签：`是否绝育` / `是否领养` / `返回喵星`（勾选=是）；列表卡片与详情页状态标签双向显示：`已绝育/未绝育`、`已领养/待领养`；喵星猫不显示领养标签；`cat.inCatStar` 与 `form.inCatStar` 文案统一为「返回喵星」 | `tagfix-list.jpg` / `tagfix-list-2.jpg` / `tagfix-detail-after-save.jpg` / `tagfix-memorial.jpg` / `tagfix-memorial-list.jpg` |
| F6 | 标签保存后列表与详情都要能正确显示；标签保留扩展接口、暂时还是 5 个 | 列表卡片原本完全不显示性格标签；标签 key→文案映射散落在各页面 | 新增 `miniprogram/utils/tags.js` 注册表（`TAG_DEFS`），页面统一用 `tagLabel()` / `tagOptions()`；列表卡片新增性格标签行；服务端上限改为跟随 `TAG_KEYS.length` 并去重 | `tagfix-list.jpg` / `tagfix-detail-after-save.jpg` |

**语义约定（按 PROJECT-HANDOFF §字段表）**：`isNeutered=true` → 已绝育 / `false` → 未绝育；`isAdopted=true` → 已领养 / `false` → 待领养；`isInCatStar=true` → 返回喵星且不显示领养标签。

**验证（模拟器，owner 账号）**
- 标签切换：点「温顺」→ `form.tags=["gentle"]` + chip 变深；再点 → `[]` + 变浅（截图 `tagfix-form-tap1.jpg`）
- 保存链路：编辑「西特乐」加「温顺」→ 提交 → DB `personalityTags=["friendly","foodie","gentle"]` → 详情显示三个标签（`tagfix-detail-after-save.jpg`）→ 再取消「温顺」提交 → DB 复原 `["friendly","foodie"]`
- 列表：西土城「橘座」= 已绝育 / 待领养 + 贪吃/亲人；「大白」= 未绝育 / 待领养（`tagfix-list-2.jpg`）；纪念墙老黄/阿黑 = 返回喵星 + 只有绝育标签
- 回归：`node --test` **99/99**、`check-i18n` **236 keys OK**、console 无 error/warn

**顺带清理的数据漂移**：`seed-cat-2 小灰` 在云库里 `isInCatStar=true`（与 seed 定义不符，早前测试留下的脏数据），已按 seed 定义改回 `false`，避免演示时把活猫显示成「返回喵星」。

**待同步（文档阶段）**：设计文档 v1.7 里「系统标签（已绝育 / 待领养 / 返回喵星）」的措辞需与本次语义调整对齐（已领养=isAdopted true）。

## 缺陷修复记录（第三轮真机反馈，2026-11-17）

| # | owner 描述 | 根因 | 修复 | 证据 |
|---|-----------|------|------|------|
| F7 | 搜索后把搜索框内容删掉，列表仍只剩搜索命中那只（例如只剩「西特乐」）；删字过程中命中变多也不会恢复 | `applyFilter()` 把过滤结果直接写回 `this.data.cats`，下一次过滤又拿**上一次过滤结果**再过滤 → 逐次收窄不可逆 | 新增实例缓存 `this.allCats`（全量已渲染列表），`applyFilter()` 永远从 `allCats` 过滤；切 Tab 时清空缓存；`refreshLang` 也走同一条路径 | `searchfix-search.jpg`（搜「西」=1 条）、`searchfix-cleared.jpg`（清空后 6 条全部回来） |

**验证（模拟器，owner 账号）**
- 真实输入事件逐字收窄再清空：`西特乐 → 西特 → 西 → (空)`，列表条数 `1 → 1 → 1 → 6`（`橘座,三花,西特乐,小灰,大白,煤球`）
- 纪念墙多命中场景：`黄 → 空 → 阿 → 空`，条数 `2 → 1 → 2 → 1 → 2`（老黄/阿黑）
- 切 Tab、切排序后搜索词保留且过滤仍基于新列表；`refreshLang`（切语言）后过滤结果不丢
- 回归：`node --test` 99/99、`check-i18n` 236 keys、console 无 error/warn

**顺带核对演示数据**：`seed-cat-10 阿黑` 的 `isInCatStar` 在 03:36 被改成 false（早前测试/真机试操作留下的漂移，与 seed 定义不符），已按 seed 改回 true，纪念墙恢复 老黄 + 阿黑 两只。全量对比：10 只 seed 猫字段现已与 `seed-data.js` 完全一致。

## 缺陷修复记录（第四轮真机反馈，2026-11-17）

| # | owner 描述 | 根因 | 修复 | 证据 |
|---|-----------|------|------|------|
| F8 | 种子猫的照片格子里显示「没上传照片时的占位图」，不符合逻辑；没照片就该显示「暂无照片」 | `seed` 曾把一张 600×600 占位图当成真实照片写进每只种子猫的 `photos[]`（初衷是让列表有封面图），于是详情页照片区把它当照片展示，还带着「封面/删除」按钮和上传者昵称 | ① `buildSeedCats()` 不再预置照片：`photos: []`、`coverPhotoId: null`；② `seed` 不再上传占位图（删除 `ensurePlaceholder` / 云函数内 `assets/cat-placeholder.png` / `config.placeholderFileId` 写入）；③ 线上 10 只种子猫的占位照片已用 `deletePhoto` 清掉（`coverPhotoId` 自动置 null） | `photofix-detail-empty.jpg`（详情：暂无照片 + 上传照片）、`photofix-list.jpg`（列表：本地占位封面、无上传者昵称） |

**验证**
- 云库 10 只种子猫：`photos=[]`、`coverPhotoId=null`（查询结果逐条确认）
- 详情页（小灰）：封面回退本地占位图、照片区显示「暂无照片」+「上传照片」按钮，无「封面/删除」伪按钮
- 列表：封面回退本地占位图，不再出现 `铲屎官_8663` 覆盖昵称（占位图本来就没有上传者）
- 回归：`node --test` **97/97**（删掉 3 条占位照片相关断言，新增「种子猫不预置照片」断言）、`check-i18n` 236 keys、console 无 error/warn

**待部署**：`seed`/`seed-data` 是云函数代码，需部署后才生效（未部署时若再跑 `seed`，占位照片会重新出现）。

## 云函数部署记录（2026-11-17 04:05）

- 部署 `api`：35 files / 38.1 KB，`cloud_fn_info` 状态 `Active`
- 首次部署（PR #18 版本）后实跑 `seed` 返回 `VALIDATION err.validation`：`handlers/seed.js` 精简时误删 `const CONFIG`，而 `seed()` 末尾仍写 `config.seededAt` → ReferenceError
- PR #19 补回常量并新增 `seed()` handler 单测（fake db 跑完整 seed），重新部署后实跑 `seed` 返回 `{cats:10, comments:25}`
- 部署后核对：10 只种子猫 `photos=[]` / `coverPhotoId=null`、seeded 评论 25 条、`config.seededAt` 已写；owner 自建猫「西特乐」2 张照片与 `isAdmin` 均正常（`deploy-check-detail-empty.jpg`）
- 部署后顺便验证 PR #16 的标签去重：`updateCat` 传 `['shy','shy','nervous']` → 落库 `['shy','nervous']`

## 功能变更（第五轮真机反馈，2026-11-17）

### F9 点赞支持「取消赞」+ 三连点赞控件

**需求**：只有点赞不能取消 → 增加取消赞；点赞控件三连排布（左爱心 +1 / 中间数字 / 右心碎 -1，左右深色、中间浅色）；用户点过赞时左爱心变「沉粉色」，取消到自己点过的数量后恢复；列表页与详情页都要有；保持「点几次最多取消几次」，不能把赞扣成负数。

**服务端（`handlers/cats.js`）**
- `listCats` / `getCat` 为登录用户补 `myLikeCount`（该用户在这只猫上的点赞次数），一次 `where in` 批量查 `cat_likes`，避免 N+1
- `unlike`：只能减自己点过的量；没点过直接返回 0；并发扣成负数时钉回 0 且不扣总数；喵星猫点赞/取消赞都返回 `VALIDATION err.cat.inCatStar`

**客户端**
- 新增图标（`scripts/gen-assets.py` 几何绘制，无字体依赖）：`like-heart.png`（白）、`like-heart-active.png`（沉粉 #C85A82）、`unlike-heart.png`（心碎白）
- `cat-card` 组件：`row-meta` 右侧改为三连控件，组件只 `triggerEvent('like'/'unlike')`，由页面负责网络与状态同步；去掉原来的「N 赞」文本
- 列表页：`onCardLike` / `onCardUnlike` → `like`/`unlike` 接口 → 同步 `rawCats` / `allCats` / `cats` 三处数据（刷新语言、过滤都基于同一份）
- 详情页：`meta-row` 右侧改为三连控件，删除页面下方大点赞按钮；点赞/取消后同步 `likeTotal` 与 `cat.myLikeCount`
- 状态：`myLikeCount > 0` → 左图标用沉粉版；`myLikeCount === 0` → 右心碎置灰（`.seg-disabled`）；喵星猫整个控件置灰（`.pill-disabled`）

**单测**：新增 `tests/like-unlike.test.js` 8 条（内存版云数据库 fake）：首次点赞、重复点赞累加、取消一次、取消到 0 后再取消不扣成负数、没点过时不变、喵星猫双向拒绝、`getCat`/`listCats` 的 `myLikeCount`。全套 **107/107**。

**验证（模拟器）**：详情页三花点赞 12→13、左心变粉（`likefix-detail-liked.jpg`）；再点心碎 13→12、图标恢复白色；连点心碎到 0 后再点无变化；列表卡片同样三连控件与粉色态（`likefix-list.jpg`、`likefix-list-liked.jpg`）。

### F9 部署后复验（2026-11-17 04:2x）

- 云函数 `api` 重新部署：36 files / 40.8 KB，状态 `Active`
- 冷启动/刷新后点赞状态持久化：
  - 详情页三花点赞 → `13 / mine=1`，`reLaunch` 重进详情 → 仍 `13 / 1`（截图 `likefix-detail-persisted.jpg`）
  - 取消赞 → `12 / 0`，`reLaunch` 重进 → 仍 `12 / 0`
  - 再点取消 → 仍 `12 / 0`（不能取消比点过的更多）
- 列表页持久化：给橘座点赞后重进首页 → 卡片显示 `13` + 沉粉爱心（截图 `likefix-list-persisted.jpg`）；取消后回到 `12` + 白色
- 喵星猫（老黄）：`like` / `unlike` 均返回 `VALIDATION err.cat.inCatStar`，前端控件整体置灰
- 数据复原：测试点赞都已取消（`cat_likes` 里只剩两条 `count: 0` 的历史记录，不影响展示）

## 需求变更（第六轮，2026-11-17）

### F10 喵星猫也可以点赞 / 取消赞

**owner 说明**：返回喵星的猫仍然可以点赞和取消赞 —— 同学们想起去世的猫还是想给它点赞。

**改动**
- 服务端 `handlers/cats.js`：`like` / `unlike` 去掉 `isInCatStar` 拦截（保留「猫不存在/已删除」与「取消不得超过点过的量」两条约束）
- 详情页：点赞控件不再对喵星猫置灰；去掉点赞前端的「喵星猫不能点赞」提示
- 列表卡片：同样不再置灰
- 清理不再使用的 `.pill-disabled` 样式
- 单测：原来的「喵星猫 like/unlike 均返回 VALIDATION」改为「喵星猫同样可以点赞与取消赞（21 → 22 → 21）」

**保留不变**：喵星猫封面仍灰度 + 「返回喵星」徽标；仍不显示领养标签。

> 注意：设计文档 v1.7 里「喵星猫点赞置灰、点击提示已回喵星」的规则已被本需求覆盖，文档阶段需同步修订。

**验证（部署后）**：见下方「F10 部署后复验」。

### F10 部署后复验（2026-11-17 04:31）

- 云函数 `api` 重新部署：36 files / 40.9 KB，`Active`
- 纪念墙「老黄」详情页点赞：21 → **22**，左心变沉粉（`memorial-like-liked.jpg`），封面仍灰度 + 「返回喵星」徽标
- 再点心碎：22 → 21，`mine=0`，图标恢复白色；`reLaunch` 重进仍为 21 / 0（持久化正常）
- 纪念墙列表：老黄 21、阿黑 14 的点赞控件均为正常可点状态（不再是置灰）（`memorial-like-list.jpg`）
- 数据：测试点赞已取消，老黄回到 21、阿黑 14

## 需求变更（第七轮，2026-11-17）

### F11 照片上传：150KB 硬限制 → 客户端压缩到目标体积（方案 C）

**背景**：主流手机单张照片 3–10MB（48MP 全开 10–15MB、2 亿像素 30–50MB），150KB 限制让绝大多数照片直接失败。而且 `wx.chooseMedia(sizeType:['compressed'])` 的压缩不可控（安卓有压缩失效机型，实测仍返回 4–5MB）。

**owner 拍板（方案 C）**：客户端主动压缩到目标体积 + 服务端兜底；不做「看原图」；压缩后仍过大时允许放宽。

**实现**
- 新增 `miniprogram/utils/image.js` → `preparePhoto(file)`：
  - ≤400KB 直接用
  - 否则 `wx.compressImage({ quality: 80, compressedWidth: 1600 })`（原图长边 ≤1600 时只压质量）
  - 压完仍 >800KB → 再压到 `quality: 60`
  - 仍 >5MB → 抛 `PHOTO_TOO_LARGE`，提示换图/裁剪
  - 压缩 API 不可用/失败（个别机型、png）→ 原图 ≤5MB 放行，不卡死用户
- 详情页 `onUploadPhoto` 改为「压缩 → 上传 → 登记」，loading 覆盖整个压缩+上传过程
- 服务端 `MAX_PHOTO_BYTES` 150KB → **5MB** 兜底；`photo.tooLarge` 文案改为「图片过大（压缩后仍超过 5MB），请换一张或裁剪后再传」
- 单测：`photo-util.test.js` 上限断言改 5MB

**验证**
- 真实大图（3000×2000 / 1,177,714 B = 1150KB）经 `preparePhoto` 后上传文件 **661,911 B（647KB）**，长边压到 1600
- 部署前服务端仍是 150KB 旧版 → 上传被拒（预期）；部署后复验见下

### F11 部署后复验（2026-11-17 04:5x）

云函数 `api` 重新部署：36 files / 41.0 KB，`Active`。端到端流程（模拟器，owner 账号，测试对象「斜刘海」原本 0 张照片）：

| 场景 | 输入 | 上传文件大小 | 结果 |
|---|---|---|---|
| 大图（>400KB） | 443KB 原图 | **299,846 B（293KB）** | 压缩后上传成功、照片登记成功 |
| 大图（更早一次） | 1,150KB 原图 | 661,911 B（647KB） | 压到长边 1600 后落在第二档阈值内 |
| 小图（≤400KB） | 600×400 / ~19KB | **19,186 B**（未压缩直传） | 走直传分支，体积不变 |
| 超大（>5MB） | 伪造 6MB 文件 | 无上传调用 | 前置拦截，提示「图片过大…」 |

- 测试上传的 2 张照片已通过 `deletePhoto` 删除，斜刘海恢复 `photos=[]`、`coverPhotoId=null`
- 备注：`deletePhoto` 只删数据库记录、不删云存储原文件（既有设计），因此云存储里会留下约 320KB 测试残留文件，不影响功能

### F12 一次可选 9 张照片上传

**需求**：上传图片一次只能选 1 张 → 改成一次最多选 9 张（owner 反馈）。

**实现**
- `wx.chooseMedia({ count: 9 })`（微信单次选图上限就是 9）
- 新增 `uploadPhotos(files)`：**串行**逐张「压缩 → 云存储上传 → `uploadPhoto` 登记」，避免 9 张并发压缩/上传把内存和弱网打爆
- loading 显示当前进度 `3/9`
- 单张失败不打断整批：统计成功/失败数，全部成功 → 「上传成功」；有失败 → 「已上传 {ok} 张，{fail} 张失败」（i18n 新增 `photo.uploadPartial`）
- 云存储路径加序号后缀 `${Date.now()}_${i}.jpg`，避免同毫秒碰撞

**验证（模拟器，测试猫「斜刘海」原本 0 张照片）**
- 模拟一次选 3 张 → 3 次上传全部登记成功，封面自动取第一张，照片墙显示 3 张（`multiupload-3photos.jpg`）
- 模拟「2 张正常 + 1 张 6MB 超大」→ 只发起 2 次上传、登记 2 张，走「已上传 2 张，1 张失败」提示（无断批）
- 测试照片已全部删除，斜刘海恢复 `photos=[]`、`coverPhotoId=null`

### F13 列表卡片封面高度放大到 1.5 倍

**需求**：列表页猫卡片里的照片高度有点窄，看着不方便 → 放大到原来的 3/2（owner 反馈）。

**改动**：`miniprogram/components/cat-card/index.wxss` 中 `.cover` 高度 `320rpx → 480rpx`（宽度仍 100%，`aspectFill` 裁切比例自适应）。纯样式改动，无逻辑影响。

**验证**：模拟器列表页 — 占位封面卡片（`cardcover-480.jpg`）、真实照片卡片（`cardcover-480-photo.jpg`）封面均明显变高，卡片其它信息（名字/日期/状态标签/性格标签/点赞三连）布局不受影响。

### F14 评论：显式删除按钮（按权限显示）+ 超长评论换行

**需求（owner）**
1. 评论没有删除按钮 → 在每条评论右侧加删除按钮；管理员/总管理员可删任何人的评论，普通用户只能删自己的，别人的评论位置不显示按钮
2. 超长评论不换行、横向撑出屏幕 → 需要换行

**实现**
- WXML：评论头部改 `comment-head`（昵称左、删除按钮右），按钮 `wx:if="{{item.canDelete}}"` 控制显隐
- 权限来源：服务端 `listComments` 的 `projectComment` 只给「可删」的人下发 `canDelete`（admin/owner 全部、普通用户仅自己的），服务端 `deleteComment` 二次校验 → 前端不自己判角色
- 点击删除 → `wx.showModal` 二次确认（文案「删除评论 / 删除后不可恢复，确定删除这条评论？」）→ `deleteComment` → 列表移除；长按入口保留，走同一删除流程
- 顺手修掉一个既有 bug：`buildText` 里 `deleteConfirm` 定义了两次（评论文案被「删除猫档案」覆盖），导致删评论弹窗显示错的文案；拆成 `deleteCommentConfirm` / `deleteCommentTitle`（新增 i18n `comment.deleteTitle`）
- WXSS：`.comment-content` 加 `white-space: pre-wrap; word-break: break-all; overflow-wrap: anywhere;`（连续英文/无空格长串也能断行）；`.comment-nick` 加 `min-width: 0` + 省略号，昵称过长不挤掉删除按钮

**验证**
| 场景 | 结果 | 证据 |
|---|---|---|
| owner 视角 | 4 条评论全部显示删除按钮 | `comment-del-owner.jpg` |
| 点删除 | 弹出「删除评论 / 删除后不可恢复，确定删除这条评论？」 | `comment-del-confirm.png` |
| 超长评论 | 连续无空格英文串自动换行，不再横向溢出 | `comment-del-owner.jpg`（第 1 条） |
| 普通用户视角 | 只有自己的评论有删除按钮（模拟渲染） | `comment-del-normal-user.jpg` |
| 服务端权限（演示账号 B） | B 看到 1 条可删（自己的）+ 3 条别人的无 canDelete；删别人的 → `FORBIDDEN`；删自己的 → 成功（已清理测试评论） | 运行时断言 |

### F15 全页面下拉刷新

**需求**：滑到最顶端后再下拉能自动刷新，**所有页面**都要有。

**实现**
- 8 个页面的 `index.json` 全部开启 `enablePullDownRefresh: true`，并设 `backgroundTextStyle: "dark"`（浅色底上刷新点才看得见；`app.json` 的 window 同步改为 dark）
- 每个页面实现 `onPullDownRefresh()`，刷新自己的数据源，结束统一 `wx.stopPullDownRefresh()`：

| 页面 | 下拉刷新做的事 |
|---|---|
| `pages/index` 首页 | 重新拉当前 tab 列表（保留搜索词/排序） |
| `pages/detail` 详情 | 重新拉猫咪详情 + 评论（含补身份） |
| `pages/me` 我的 | 重新拉个人信息 |
| `pages/users` 用户管理 | 重新拉用户列表与配置 |
| `pages/audit` 审核队列 | 重新拉待审列表 |
| `pages/my` 我的投稿 | 重新拉投稿列表 |
| `pages/submit` 添加/编辑 | 编辑模式重新拉档案；新建模式无数据可刷，直接收起动画（不清空已填内容） |
| `pages/login` 登录 | 无数据可刷，直接收起动画 |

**验证（模拟器，原生 `wx.startPullDownRefresh` 触发）**
| 场景 | 结果 |
|---|---|
| 首页：先外部把三花赞数 12→13，页面仍是 12，下拉后 | 页面变为 **13**（确实重新请求） |
| 详情页：先外部把赞数 13→14，页面仍是 13，下拉后 | 页面变为 **14** |
| 其余 6 个页面逐个触发下拉 | `startPullDownRefresh:ok`、`typeof onPullDownRefresh === 'function'`、console 无 error/warn |
| 测试用点赞 | 已取消，三花恢复种子值 12 |

截图：`pulldown-index.jpg`（下拉状态）。

### F16 我的页面：下拉刷新不再吞掉未保存的昵称/头像

**问题（owner 反馈）**：在「我的」页面改了昵称或选了新头像后，下拉刷新会把刚改的内容恢复成原样。

**根因**
- `onPullDownRefresh` 调 `loadMe()`，后者无条件用服务端数据覆盖 `nicknameDraft` / `avatarUrlDraft` → 未保存的编辑被冲掉
- 另有一个潜在 bug：头像用 `open-type="chooseAvatar"` 拿到的是**本地临时路径**，保存时直接把临时路径写进数据库 → 本次会话内看着正常，小程序重启后必然失效

**修复**
- `loadMe({ keepDrafts: true })`：有未保存修改（`dirty`）时只刷新账号信息（角色/微信绑定），**不覆盖**昵称草稿与头像预览；`onShow` 与下拉刷新都用这个模式
- 无未保存修改时行为不变（外部改了资料，下拉仍会同步）
- 昵称输入/选头像都会把 `dirty` 置 true，表单下方显示「有未保存的修改」提示（新增 i18n `me.unsavedHint`，中英同步）；保存成功置 false
- 头像改为**先上传云存储再存 fileID**（`avatars/<userId>/<ts>.jpg`），展示时用 `getTempFileURL` 换临时链接 → 重启/换设备后头像仍在
- 保存成功后把草稿同步成服务端返回值，`dirty` 归零

**验证（模拟器 + 真实原生下拉刷新）**
| 场景 | 结果 |
|---|---|
| 改昵称为「乐乐饲养员X」（未保存）→ 下拉刷新 | 昵称仍是「乐乐饲养员X」，`dirty=true`，提示可见（`me-refresh-keep-draft.jpg`） |
| 选新头像（未保存）→ 下拉刷新 | 头像预览保持不变，昵称草稿也保留 |
| 点「保存资料」 | 头像先上传云存储，服务端 `avatarUrl` = `cloud://…`（DB 查询确认）；昵称同步 |
| 保存后下拉刷新 | 昵称、头像均保持不变（头像用云存储临时链接正常显示），`dirty=false`（`me-refresh-after-save.jpg`） |
| 无修改时外部改昵称 → 下拉刷新 | 页面同步显示新昵称（`外部改名测试`），说明没挡住正常刷新 |
| 数据还原 | 测试后昵称改回「乐乐饲养员」、`avatarUrl` 置空（云存储留一个测试头像文件，约几十 KB，不影响功能） |

### F17 账号体系：用户名密码 / 绑定微信 / 注销

**需求（owner 反馈）**
- 微信注册的账号在「我的」里没地方设用户名密码 → 加按钮进入设置页；密码可显示/隐藏；可改密码。
- 忘记密码可改用微信登录。
- 绑定过微信的账号改密码免原密码；账号密码注册且未绑定微信的账号改密码必须先验原密码，这类账号也要能绑定微信。
- 用户名唯一不可重复；一个微信号只能绑一个账号、一个账号只能绑一次微信；每个账号可注销，**总管理员禁止注销**。

**实现**
- 新页面 `pages/credentials`（导航标题「账号密码」）：
  - 未设过 → 用户名 + 密码 + 确认密码（用户名 3–20 位字母/数字/下划线，设置后不可改，只作登录名）
  - 已设过 → 用户名只读 + 改密码（未绑定微信时多一个「原密码」输入框，并显示提示）
  - 每个密码输入框右侧「显示/隐藏」切换（隐藏时圆点）
  - 未绑定微信的账号在本页也有「绑定微信」按钮
- 服务端新增 action（`cloudfunctions/api/handlers/account.js`）：
  - `setCredentials`：首次设置，用户名转小写 + 全站唯一查重；已设过 → `CONFLICT err.account.usernameSet`
  - `changePassword`：绑定微信免原密码；未绑定必须原密码（`err.account.oldPasswordWrong`）；salt 每次重生成
  - `deleteAccount`：owner 禁止（`FORBIDDEN err.account.ownerCannotDelete`）；注销 = 删 users 文档 + 删本人点赞并把 `likeTotal` 扣回（不低于 0）+ 本人评论软删 + 待审投稿撤回 + 已通过档案保留但 `submittedBy` 置空
  - `bindWechat` 收紧：账号已绑过微信不允许换绑（`err.auth.wechatAlreadyBound`）；该微信已属他人 → `err.auth.wechatBound`（原逻辑保留）
- `projectUser` 增加 `hasWechat` / `hasPassword`（前端据此决定文案与是否需要原密码），仍不返回 openid/hash/salt/token
- 「我的」页：
  - 新增入口「设置用户名密码 / 用户名与密码」（按是否已设切换文案），资料卡显示用户名
  - 新增「注销账号」区（owner 不显示），点一次进入二次确认（取消 / 确认注销），成功后清 token 回登录页
  - 未绑定微信的账号：头像按钮降级为静态头像 + 提示「绑定微信后可设置微信头像」，昵称输入不用 `type="nickname"`
- 登录页：密码框下方「忘记密码？」→ 展开说明 +「改用微信登录」按钮（绑定过微信的账号可走微信一键登录；未绑定的账号无法找回，文案已说明）
- i18n 中英同步（239 → 278 keys，`node scripts/check-i18n.js` 通过）；服务端单测 107 → 116（新增 `tests/account-handler.test.js`：设置/唯一性/改密两种鉴权/绑定约束/注销清理）
- 已部署云函数（39 files / 46.4 KB）

**验证（模拟器端到端，`main` 前的最新部署）**
| 场景 | 结果 | 证据 |
|---|---|---|
| owner（微信注册）在「我的」看到「设置用户名密码」 | 设置页为「设置用户名密码」模式 | `account-credentials-page.jpg` |
| 设置用户名密码 `owner_test01` → 返回 | 资料卡显示用户名，入口变「用户名与密码」；DB `username`/`salt`/`passwordHash` 写入 | `account-me-after-set.jpg` |
| 绑定微信的账号改密码 | 无「原密码」框，提示「已绑定微信，修改密码无需输入原密码」；只填新密码即改成功（DB hash 变化） | `account-change-password-wechat.jpg` |
| 密码显示/隐藏 | 点「显示」→ 明文 `secret456`、按钮变「隐藏」；确认框仍为圆点 | `account-password-visible.jpg` |
| 用账号密码登录 owner 账号 | `owner_test01/secret456` 登录成功，进入首页，「我的」显示身份「创建者」 | 运行时断言 |
| 账号密码注册的账号（`tony_test01`，未绑微信）「我的」 | 静态头像 + 「绑定微信后可设置微信头像」；有「绑定微信」按钮与「注销账号」区 | `account-me-unbound.jpg` |
| 未绑微信账号点「绑定微信」 | toast「该微信已绑定其他账号」（该微信已属 owner，符合一微信一账号） | `account-bind-wechat-conflict.jpg` |
| 未绑微信账号改密码 | 多出「原密码」框 + 提示「未绑定微信，修改密码需先验证原密码」 | `account-change-password-unbound.jpg` |
| 原密码输错 → 保存 | 页面内红字「原密码不正确」，不跳转、密码不变 | `account-old-password-wrong.jpg` |
| 原密码正确 → 改密码 → 再改回 `secret123` | 两次都成功；最后用 `tony_test01/secret123` 重新登录成功 | 运行时断言 |
| 注册临时账号 `temp_del9` → 注销 | 点「注销账号」出现「取消 / 确认注销」二次确认（含删除范围说明） | `account-delete-confirm.jpg` |
| 确认注销 | 回登录页；DB 中该用户文档已消失（只剩 owner 与 tony_test01） | `account-deleted-to-login.jpg` |
| 直接以 owner token 调 `deleteAccount` | `{ok:false, code:'FORBIDDEN', msgKey:'err.account.ownerCannotDelete'}`（服务端真的拦住） | 运行时断言 |
| 测试数据还原 | owner 用户名/密码/salt 置回 `null`、`avatarUrl`/昵称未动；「我的」入口回到「设置用户名密码」；模拟器留在 owner 登录态 | `account-restored-owner.jpg` |

**说明**
- 用户名设为登录名，**设置后不可修改**（避免改了旧登录名直接登不上）；如需换名只能注销重注册，已写进设计文档 §3.5。
- 「一个微信号不能注册多个账号」的落点是：`openid` 与账号 1:1（微信登录 / 绑定都查重，登录态与绑定都写同一字段），账号密码注册本身不写 openid（否则账号密码注册后再绑微信就自相矛盾）；因此同一台手机可以注册多个**未绑微信**的账号，但其中最多一个能绑定该微信。
- 注销不删除云存储头像文件（与删猫一致，v1 接受）。

### F18 提交带照片 + 审核中心详情 + 照片审核 + 红点待审数

**需求（owner 反馈）**
1. 普通用户添加猫时能**选填一张照片**，方便审核。
2. 审核界面点开一条能看**完整内容**（简介、照片等所有字段）再审。
3. 所有审核员收到审核通知，**一人处理完其他人不用再审**。
4. 「我的 → 审核中心」右侧显示**红点 + 待审数量**，审核后数字变化，全部审完消失。
5. 修「照片需审核」开关不生效：开关打开后普通用户上传显示成功但照片格子不显示、管理员看到「待审」却**没有地方审核**。
6. 照片审核开关**仅总管理员可设置**，普通管理员只读可见。

**实现**
- 服务端
  - `submitCat` 新增可选 `photoFileId/photoSize`：校验 fileID 属于本环境、≤5MB；普通用户提交 → 照片 `pending`（随档案一起审），管理员提交 → `approved` 且设为封面。
  - `approve` 新提交时把该档案的待审照片一并置 `approved` 并补 `coverPhotoId`（修「通过后没照片」）。
  - 新增 `approvePhoto` / `rejectPhoto`（通过：无封面时自动成为封面；驳回：从档案移除，若正是封面则置空）。
  - `listPending` 增加 `pendingPhotos` + `counts`；新增 `countPending` 供红点使用。
  - `projectCat(cat, role, viewerId)`：待审照片**上传者本人可见**（带待审角标），其他人看不到。
  - 照片审核开关仍是 `updateConfig`（仅 owner）；`listUsers` 本来就把 config 返回给 admin。
- 前端
  - `pages/submit`：新增「猫咪照片（选填）」选择/预览/更换/移除，提交时才压缩上传；编辑模式不显示。
  - `pages/audit`：三组（新提交 / 待审编辑 / 待审照片）+ 数量角标 + 缩略图；**点行进入审核详情**；保留快捷通过/驳回。
  - `pages/review`（新页面）：完整内容 + 照片 + 页内「通过/驳回（填原因）」二次确认；`CONFLICT` 提示「已被其他审核员处理」。
  - `pages/me`：审核中心右侧红点 = `countPending`，`onShow`/下拉刷新时更新（从审核页返回即刷新）。
  - `pages/users`：功能开关卡片对 admin 也显示，admin 只读（点击提示「仅创建者可修改」）；「用户管理」入口对 admin 开放。
  - `pages/detail`：上传后若进待审 → toast「已上传 N 张，等待管理员审核」；待审角标对上传者本人也显示。
- 测试：`tests/photo-review.test.js` 7 例 + `project.test.js` 1 例（124/124）；i18n 278 → 303 keys。

**验证（模拟器端到端，云函数已部署 124 例全绿）**
| 场景 | 结果 | 证据 |
|---|---|---|
| 普通用户添加猫页 | 出现「猫咪照片（选填）」虚线选择框 | `audit-submit-photo-field.jpg` |
| 选一张照片 | 显示缩略图 + 「更换照片 / 移除」 | `audit-submit-photo-picked.jpg` |
| 提交（带图） | DB：`status=pending`，`photos[0].status=pending`，fileID 在 `cats/pending/…` | DB 查询 |
| 管理员「我的」 | 「审核中心」右侧红点 **6** = 新提交 1 + 待审照片 5 | `audit-me-badge.jpg` |
| 审核中心 | 三组：新提交 **1**、待审编辑 无、待审照片 **5**，带缩略图/上传者 | `audit-center-groups.jpg` |
| 点开新提交 | 审核详情显示全部字段（名字/校区/性别/出生/简介/性格/地点/绝育/领养/喵星）+ 待审照片 + 通过/驳回 | `audit-review-detail.jpg`、`audit-review-approve-confirm.jpg` |
| 另一位管理员（临时提为 admin 的测试账号）打开审核中心 | 看到**同一份**队列（6 条，含别人提交的猫） | `audit-center-admin-view.jpg` |
| 该管理员通过「审核测试猫」 | 猫 `approved`、照片随档案过审、封面自动补；**owner 端红点 6→4、新提交清空**（一人处理完其他人不用再审） | `audit-center-after-other-admin.jpg` |
| 待审照片审核（大图） | 显示大图 + 所属猫 + 上传者 + 通过/驳回 | `audit-review-photo.jpg` |
| 通过 4 张西特乐待审照片 | 计数 4→3→2→1→0；猫咪详情 6 张照片全部 approved、无待审角标 | `audit-detail-gallery-approved.jpg` |
| 自己再传 1 张测试照片 | 详情变 7 张（1 张待审，上传者本人可见）；审核中心待审照片 1 | DB + 运行时断言 |
| 驳回该测试照片 | 队列 1→0，详情回到 6 张、0 待审 | `audit-review-photo-reject-confirm.jpg` |
| 待审编辑 | 审核详情显示「待审修改：简介 旧→新、性格 亲人/害羞→害羞」+ 当前档案全文 | `audit-center-pending-edit.jpg`、`audit-review-edit-diff.jpg` |
| 驳回待审编辑（填原因） | 页内填写原因 → 确认驳回；DB `pendingEdit=null`、`intro` 未变 | `audit-review-reject-reason.jpg` |
| 全部审完 | 红点消失（`pendingCount=0`，三组计数 0） | `audit-me-badge-cleared.jpg`、`audit-center-empty.jpg` |
| 普通管理员看功能开关 | 卡片可见、显示「仅创建者可修改」、点开关 toast 拦截、配置未变（照片需审核仍 ✓） | `audit-config-readonly-admin.jpg` |
| 英文界面 | 「Cat photo (optional) / Choose photo / Add one photo to make review easier」 | `audit-submit-photo-en.jpg` |

**数据还原**
- 西特乐上 4 张被旧 bug 卡住的待审照片（测试账号上传）已通过新审核流程通过，封面未变（仍为原封面）；如不需要可在详情页删图。
- 测试猫 `审核测试猫` 已软删除；临时测试账号 `revtest_user` / `revtest2`、临时提权已全部清理（现仅 owner + `tony_test01`）；owner 自己的账号资料（用户名 `tonyzhang857`、昵称、头像）未改动。
- `config.photoReviewRequired` 保持 `true`（owner 原本就在开启状态），AI 开关仍关闭。

**说明**
- 「审核通知」为**应用内红点/队列**；微信订阅消息通知需要公众平台模板 ID，不在本期范围（已在设计文档 §3.4 注明）。
- 审核详情页的通过/驳回使用页内确认（不用系统 `wx.showModal`），既少一次弹窗，也让自动化测试能覆盖。

### F19 修复：新提交档案的照片不再重复进「待审照片」队列

**问题（owner 反馈）**：普通用户提交新猫（带照片）后，管理员会同时在新提交和待审照片两处收到通知 —— 待审照片里那条其实就是这次新提交自带的照片，重复且不合逻辑。要求：新猫申请只在新提交处通知/审核。

**根因**：`flattenPendingPhotos` 把**所有**猫的 `pending` 照片都摊进「待审照片」，包括 `status='pending'` 的新提交档案自带的那张。

**修复**
- `flattenPendingPhotos` 只收 `status === 'approved'` 的档案的待审照片（新提交档案的照片随档案一起审）。
- `countPendingFrom` 复用同一口径 → 「我的」红点数量不再把新提交的照片算两次。
- 防御：`approvePhoto` / `rejectPhoto` 对非 `approved` 档案返回 `CONFLICT err.audit.photoInPendingCat`（文案：这张照片属于待审的新提交，请到「新提交」里和档案一起审核）。
- 审核详情（新提交）里仍能看到该照片（带「待审」角标），通过档案时照片一并过审。
- 测试：新增 1 例（新提交档案的照片不进队列、不能单独审、通过档案后变 approved），更新原有计数用例 → **125/125**。

**验证（模拟器 + 已部署云函数）**
| 场景 | 结果 | 证据 |
|---|---|---|
| 普通用户提交「照片通知测试猫」+ 1 张照片 | `listPending`：`newCats=1, photos=0, total=1`，`pendingPhotos=[]` | 运行时断言 |
| 管理员「我的」红点 | **1**（修复前会是 2） | `auditfix-badge-newcat-only.jpg` |
| 审核中心 | 新提交 **1**（带缩略图）；待审编辑 无；**待审照片 无** | `auditfix-audit-center-newcat-only.jpg` |
| 反向回归：给已通过档案追加照片（照片审核开启时） | 新图 `pending` → 待审照片 1 条（西特乐），合计 `photos=1` | 运行时断言 |
| 把上一条待审照片删除、重置开关 | 队列回到 0 | 运行时断言 |

**数据还原**
- 测试猫「照片通知测试猫」已软删除；临时账号 `revtest3` 已注销删除。
- 回归测试期间临时打开过的 `photoReviewRequired` 已恢复为**关闭**（owner 当前设置）；测试上传的 2 张照片已从西特乐删除，未动 owner 自己上传的 2 张新图。
- F18 表格里「红点 6 = 新提交 1 + 待审照片 5」是**修复前**的记录（那 5 张里包含新提交自带照片）；修复后同样场景应为「新提交 1 + 待审照片 4 = 5」。

### F20 提交表单：普通用户可填状态位 + 出生年月选填（全角色）

**需求（owner 反馈）**
1. 普通用户添加猫咪发起审核时，需要能编辑「是否绝育 / 是否领养 / 返回喵星」。
2. 出生年月在普通用户 / 管理员 / 总管理员都改为**选填**（见到猫时很难判断出生时间）。

**实现**
- 服务端 `lib/project.js`：普通用户 `submitCat` 可写字段新增 `isNeutered` / `isAdopted` / `isInCatStar`（`location` 仍只有管理员可填）；`updateCat` 规则不变（提交后这些状态位仍只有管理员能改）。
- 服务端 `lib/cat-edit.js`：出生年月本来就支持 `null`（只校验合法范围）；本次把前端默认值改成「不确定」，并补了「null 可通过、越界仍拒」的单测。
- 前端 `pages/submit`：
  - 「是否绝育 / 是否领养 / 返回喵星」三个开关从「仅管理员可见」改为**所有人可见**（出没地点仍仅管理员可见）。
  - 出生年 / 出生月选择器首项为「不确定」（新建默认），下方加提示「不确定可不填（见到猫时很难判断出生时间）」；年或月任一为「不确定」→ 提交 `{birthYear:null, birthMonth:null}`，不写半截数据。
- i18n 中英新增 `form.birthUnknown` / `form.birthHint`（304 → 306 keys）。
- 单测 125 → **128**：白名单（普通用户提交可写状态位、仍不可写 location；编辑不可写状态位）、`submitCat` 落库、出生年月 null/越界。

**验证（模拟器 + 已部署云函数）**
| 场景 | 结果 | 证据 |
|---|---|---|
| 普通用户打开「添加猫咪」 | 出生年/月默认「不确定」+ 提示；页面无「出没地点」 | `formfix-user-submit.jpg` |
| 普通用户页面下方 | 「是否绝育 / 是否领养 / 返回喵星」三个开关可点（点击后 `form.isNeutered=true`） | `formfix-user-switches.jpg` |
| 普通用户提交一只 `出生年月不填 + 已绝育 + 喵星` 的猫 | `submitCat` 成功；DB：`birthYear=null`、`birthMonth=null`、`isNeutered=true`、`isAdopted=false`、`isInCatStar=true`、`location=''`（客户端偷填的地点被剔除） | DB 查询 |
| 管理员打开该条审核详情 | 出生年月「无」、是否绝育「已绝育」、是否领养「待领养」、返回喵星「返回喵星」 | `formfix-review-detail.jpg` |
| 测试数据还原 | 测试猫已软删除、临时账号 `revtest4` 已注销；`photoReviewRequired` 未改动 | DB 查询 |

**说明**
- 「返回喵星」由普通用户提交时会进审核队列，管理员在审核详情里能直接看到，通过后列表进入纪念墙 tab —— 与管理员直接提交的状态位语义一致。
- 既有档案的出生年月显示逻辑不变：年/月都有值才显示「YYYY 年 M 月出生」。

### F21 修复：普通用户提交时勾选的「返回喵星」没有生效（审核通过后不显示 / 不进纪念墙）

**问题（owner 反馈）**：普通用户添加猫咪时选择了「返回喵星」，发起审核；审核通过后既不显示「返回喵星」，纪念墙里也没有这只猫。

**根因**
- 服务端白名单已在 F20 放开（普通用户 `submitCat` 可写 `isInCatStar` 等三个状态位），但**客户端提交时构造 payload 的代码还留在 `if (this.data.isAdmin)` 里** —— 普通用户虽然能点开关，值却没发给服务端，落库就是 `isInCatStar: false`。审核通过后自然不显示、也不进纪念墙。
- 属于 F20 的客户端漏改（当时 E2E 用接口直接提交，绕过了表单层，所以没暴露）。

**修复**
- `pages/submit/index.js`：三个状态位改成「新建提交时所有人都发送」；`location` 仍只有管理员发送。编辑模式下普通用户不显示/不发送这三个开关（避免改了没用的假象）。
- `pages/submit/index.wxml`：状态开关区在「编辑 + 非管理员」时隐藏（新建、以及管理员编辑时显示）。
- 另给状态开关与纪念墙 tab 加了测试 id（`#switch-*`、`#tab-memorial`），便于自动化回归。

**验证（模拟器，客户表单真实点选）**
| 场景 | 结果 | 证据 |
|---|---|---|
| 普通用户登录 → 添加猫咪 → 只勾「返回喵星」→ 提交 | DB：`status=pending`、`isInCatStar=true`（修复前为 false） | DB 查询 |
| 管理员在审核详情通过 | `getCat` 返回 `status=approved, isInCatStar=true` | 运行时断言 |
| 首页「纪念墙」tab | 喵星测试猫出现在列表，卡片带「返回喵星」角标、封面黑白 | `memorialfix-list.jpg` |
| 喵星测试猫详情页 | 顶部「返回喵星」角标、封面黑白、不显示「待领养」 | `memorialfix-detail.jpg` |
| 数据还原 | 测试猫已软删除、临时账号 `revtest5` 已注销；纪念墙恢复为 阿黑 / 老黄 | 运行时断言 |

**说明**
- 本次为纯客户端改动，**不需要重新部署云函数**。
- 用真实设备测试需要重新编译/预览（体验版仍是旧代码，未上传）。
- 之前测试时被删掉的「福宝」是旧代码提交的（库里 `isInCatStar=false`），如需要恢复并标为喵星可以再说。

### F22 管理员操作不经过审核：提交/编辑直接生效 + 上传照片不再自审

**问题（owner 反馈）**
1. 普通管理员添加猫咪后，功能上直接成功，但提示仍是「已提交，等待审核」，文案不符。
2. 普通管理员上传猫咪照片时被「照片需审核」开关拦成待审，而且自己能在审核中心看到并发给自己审核 —— 自己审自己，不合逻辑。要求管理员上传照片、修改档案都直接生效、不需要任何审核。

**实现**
- 服务端 `handlers/photos.js`：`uploadPhoto` 的状态改为 `isAdmin(user) ? 'approved' : photoStatus(config)` —— **admin / owner 上传直接 approved**（无封面时照旧自动设为封面），「照片需审核」只约束普通用户。自审条目因此不再产生。
- 服务端 `submitCat` / `updateCat` 本来就是 `isAdmin` 直接生效（无需改动）；本次补了 `uploadPhoto` 的管理员分支单测。
- 客户端 `pages/submit`：
  - 提交按钮下方提示按身份切换：管理员「管理员提交后直接生效，立即展示在列表里」，普通用户保持「提交后由管理员审核，通过后展示在列表里」。
  - 成功 toast：管理员「已保存并生效」，普通用户保持「已提交，等待审核」。
- i18n 中英新增 `submit.hintAdmin` / `submit.successAdmin`（306 → 308 keys）。
- 单测 128 → **133**（新增 `tests/photos-handler.test.js` 5 例：admin/owner 直通、普通用户开/关、非法 fileID）。

**验证（模拟器 + 已部署云函数）**
| 场景 | 结果 | 证据 |
|---|---|---|
| 管理员打开「添加猫咪」 | 底部提示「管理员提交后直接生效，立即展示在列表里」 | `adminfix-submit-hint.jpg` |
| 管理员提交一只新猫 | toast「已保存并生效」；DB `status=approved`、列表立即可见 | `adminfix-submit-toast.jpg` + DB 查询 |
| 「照片需审核」开启时管理员上传照片 | `uploadPhoto` 返回 `status=approved`，立即显示在详情、无「待审」角标 | 运行时断言 |
| 管理员上传后审核中心 | `pending 照片 0`、`counts.total=0`（不再出现自审条目） | 运行时断言 |
| 普通用户上传/提交（回归） | 仍按开关进待审；提交仍是「待审」 | 单测 + F18/F21 记录 |
| 数据还原 | 测试猫软删除、测试照片删除；西特乐未被改动（owner 自己新增的图片保留） | DB 查询 |

**说明**
- 服务端已重新部署（`uploadPhoto` 逻辑变更），客户端需重新编译/预览后生效；体验版未上传。

### F23 收紧评论删除权限：普通管理员不能删其他管理员 / 总管理员的评论

**问题（owner 反馈）**：普通管理员可以删除总管理员的评论。要求：普通管理员只能删自己的评论和普通用户的评论，**不能删其他管理员及总管理员的评论**；无权限的评论不显示删除按钮。

**根因**
- `canDeleteComment` 只要 `isAdmin(viewer.role)` 就返回 `true`，不区分评论作者角色；评论文档里也没有作者角色，导致普通管理员对任何评论都能删。

**修复**
- `lib/comments-util.js`：`canDeleteComment(user, comment, authorRole)` 新规则
  - 自己的评论 → 可删（任何角色）；
  - `owner` → 可删任何人的；
  - `admin` → 仅当作者是 `user` 时可删；其他 admin / owner / 查不到作者（null）→ 不可删；
  - 普通用户 → 仅自己的。
- `handlers/comments.js`：
  - `listComments` 批量取评论作者**当前**角色（按唯一作者逐个按 `_id` 取用户文档，评论作者数量少、比 `_id` 的 in 查询更稳），逐条算 `canDelete`，无权限的评论不返回该字段 → 前端不显示删除按钮。
  - `deleteComment` 同样取作者角色兜底判定，越权返回 `FORBIDDEN`，不写库。
- 单测 133 → **141**（`comments-util` 新增 5 例 + 新文件 `tests/comments-delete.test.js` 5 例：列表视角可见性、越权删除被拒且不写库、owner 可删管理员评论等）。

**验证（模拟器 + 已部署云函数）**
| 场景 | 结果 |
|---|---|
| 普通管理员视角打开西特乐详情（评论作者：普通用户 1 条、总管理员 2 条、自己 1 条） | 只有自己的评论与普通用户那条带 `canDelete`；总管理员两条不带 → 页面不显示删除按钮 |
| 普通管理员直接调 `deleteComment` 删总管理员评论 | `FORBIDDEN err.FORBIDDEN`，评论 `deleted` 仍为 false（未写库） |
| 普通管理员调 `deleteComment` 删普通用户评论 | 允许（服务端规则；测试时未真删真实评论） |
| 总管理员视角 | 所有评论都带 `canDelete`（可删任何人） |
| 普通用户视角 | 只有自己的评论可删 |
| 数据还原 | 临时管理员账号 `revtest6` 及其测试评论已清理 |

**说明**
- 服务端已重新部署；客户端无改动（删除按钮本来就是按服务端下发的 `canDelete` 显示）。

### F24 用户管理：绑定微信的用户显示「微信号」，去掉用户名后的「微信」二字

**需求（owner 反馈）**
- 未绑定微信的用户维持现状。
- 绑定微信的用户：
  1. 用户名后面不再显示「微信」二字；
  2. 昵称下方、用户名上方显示微信号；
  3. 微信注册但没设置用户名密码时，只显示微信号（不显示用户名行）。

**实现**
- 服务端 `handlers/admin.js` `projectUserRow` 新增 `wechatId`（= 该账号绑定的 `openid`，未绑定为空串），仅 `listUsers`（管理员接口）下发；`openid` 字段本身仍不下发。
- 客户端 `pages/users`：行内改为「昵称 → 微信号 → 用户名」三行；微信号行仅在 `hasWechat` 时显示，用户名行仅在 `username` 非空时显示；删除原来的「微信」后缀标签。
- i18n：新增 `users.wechatIdLabel`（中「微信号：」/ 英「WeChat ID: 」），删除不再使用的 `users.subWechat`（308 keys 不变）。
- 单测：`listUsers` 断言绑定用户 `wechatId === openid`、未绑定为空，且不直接暴露 `openid` 字段（141/141）。

**验证（模拟器 + 已部署云函数）**
| 场景 | 结果 | 证据 |
|---|---|---|
| 用户列表（owner 视角） | 乐乐饲养员（创建者，已绑微信）：昵称 → 「微信号：oaiIK…」→ 「tonyzhang857」；用户名后无「微信」 | `usersfix-wechat-id.jpg` |
| 未绑定微信的用户（tony_test01 / zqy01 等） | 与之前一致：昵称 + 角色 + 用户名，无微信号行 | 同上截图 |
| 微信注册但无用户名的账号（代码路径） | 只显示昵称 + 微信号，不渲染用户名行（`wx:if` 控制） | 单测 + WXML 逻辑 |

**说明**
- 小程序平台拿不到用户真实微信号（微信 2022 后不再提供），这里显示的是该账号绑定的微信身份标识（openid），用于管理员区分账号；如需展示用户自填的联系微信号需要再加一个资料字段，可以再说。
- 服务端已重新部署；客户端需重新编译/预览（体验版未上传）。

### F25 交付前全量代码/功能自查（2026-11-17）

**背景**：owner 要求对 main 做一次完整审查（逻辑错误/权限/体验），发现问题直接修复并测试通过。审查由 4 个方向并行（服务端权限与安全、服务端业务逻辑、小程序前端、测试与配置一致性），修复分 3 个 PR（#36 服务端、#37 前端、#38 仓库清理）。

**修掉的主要问题**
| 严重度 | 问题 | 修复 |
|---|---|---|
| 高（安全） | `login` 认领 owner fail-open：config 读取异常被当「未认领」、写回用 `update` 不创建文档 → 新环境/误删 config 时**任意新微信用户都会成为 owner** | 读失败 fail-closed；首次 `add` 原子创建 + 写后回读；并发只产生一个 owner；认领失败回滚 |
| 高（数据丢失） | 驳回「待审编辑」不写 `rejectReason`，管理员填的理由直接丢，提交者无感知 | 驳回时写入理由；重新提交时清旧理由；我的提交页展示 |
| 高（体验/演示） | 「我的提交」点待审/驳回条目必报「猫咪不存在」 | 非 approved 不跳详情，提示当前状态 |
| 中 | 编辑/审批后返回详情/我的页不刷新；首页切 tab 竞态导致列表与高亮不一致；未登录可进提交表单、提交时被 reLaunch 丢数据 | onShow 刷新、请求序号、登录前置 |
| 中 | `seed` 清空全库点赞但只重建种子猫计数；`uploadPhoto` 可给待审/驳回档案塞图；待审猫可点赞/评论；非本环境 fileID 可登记 | 只清种子猫赞、只收已通过档案照片、like/addComment 校验、fileID 精确前缀 |
| 中 | 普通用户「编辑已通过档案」入口（设计 §2.2/§3.4 有写，但一直没实现前端入口） | 曾试过下发 `canEdit` 开放给登录用户；**owner 2026-11-17 决定不要该功能，已回退**：详情页「编辑档案」仅管理员可见，服务端恢复「普通用户只能编辑自己提交的猫」 |
| 低 | 提交页 picker 无 value 重开即重置、EN 模式默认昵称未翻译、`getTempFileURL` >50 张整批失败、连点赞/连发评论无并发保护、管理员行仍显示禁言、主包 1.1MB 脚手架图 | 已逐一修复（#37/#38） |

**验证**
- 单测 141 → **206**（补齐 login/register/loginByPassword/setProfile/getMe/logout/reject/addComment/deleteCat/setCover/deletePhoto/listMySubmissions 等原覆盖缺口 + 本轮新增边界）。
- `node scripts/check-i18n.js` OK（308/308）；全部 73 个 JS 文件 `node --check` 通过；模拟器重新编译后 console 无 error/warn。
- 前端运行时抽查：「我的提交」pending/rejected 点击拦截（monkeypatch 断言不跳转）、编辑表单 picker 回填、详情页管理员编辑/删除入口。
- 证据截图：`review-fix-detail-actions.jpg`、`review-fix-edit-form.jpg`。

**已知限制（本轮未修，记录在案）**
- 照片数组「读-改-写」并发丢更新（两名管理员同时审同一只猫的两张照片）——需要事务，演示单审核员不触发。
- 列表/审核队列固定上限 100 条；猫数 >100 时红点与排序会不准（当前种子 10 只，安全）。
- 云存储孤儿文件（删照片/头像不删文件）；`reset` 不重置 `config` 开关（README 已注明演示前手动核对）。
- 集合权限与索引需在云开发控制台手点确认（「所有用户不可读写」）；这是隐私承诺的最后一道防线，发布前请 owner 确认。

**当前状态（2026-11-17 收尾）**：main 已含 #36/#37/#38/#39；云函数 `api` 已重新部署（已验证新逻辑生效）；体验版 **1.0.4 已上传**；真机需用新版体验版回归。

---

# v2 功能验收（品种/关系/失踪/筛选/用户搜索/看板/收藏）

> 依据 `docs/PRD-v2.md`。
> 前置：云函数已部署；`cat_favorites`、`cat_relations` 已创建。**注意：CLI 创建的集合默认不是「所有用户不可读写」，需 owner 在云开发控制台确认权限（见文末）。**
> 证据截图统一在 `docs/demo/v2-*.jpg`。

| 编号 | 操作/判据 | 模拟器 | 真机 |
|---|---|---|---|
| F26 | 新建/编辑可选品种（含未知）；列表卡/详情在性别右侧显示浅绿品种标签；未知不显示；中英正确 | ☑ 表单/两级选择器/未知不展示（`v2-submit-breed.jpg`）；列表 `v2-breed-card.jpg`、详情 `v2-breed-detail.jpg`（西特乐·奶牛）；无品种卡不显示 | ☐ |
| F27 | 新建猫加关系；A 设 B 为爸爸 → B 显示「孩子/儿子」；B 改 A 为妈妈 → A 侧自动对应；无自环/重复 | ☑ 真实接口：A 设 B 为 son → B 侧显示 mother；B 改 A 为 daughter → A 侧显示 father（一对猫只保留一条） | ☐ |
| F28 | 关系区在出没地点下方、照片上方；头像/名字/关系三行换行正常；点卡片进对方详情 | ☑ 详情关系区渲染 4 张卡、三行样式、自动换行（`v2-detail-rel2.jpg`）；点卡跳转 handler 已接 | ☐ |
| F29 | 失踪灰色标签仅 true 显示；失踪与喵星互斥（前端+服务端）；领养+喵星同时显示 | ☑ 线上「小弹」`isMissing=true`：列表灰色「失踪」标签（`v2-filter6-missing-empty.jpg`）；互斥单测覆盖 | ☐ |
| F30 | 性别/品种/绝育/领养/失踪/返回喵星多选组合；与搜索、校区 tab 叠加；清空恢复；空态 | ☑ 面板 6 组（`v2-filter6-panel2.jpg`）；「返回喵星=已」筛出 2 只灰卡（`v2-filter6-catstar-list.jpg`）；「失踪=已」筛出小弹；重置恢复 | ☐ |
| F31 | 用户搜索匹配昵称/用户名/微信号；边输入边筛，删字恢复 | ☑ 真实用户列表：输入「乐乐」=1 条（`v2-users-search.jpg`）；纯函数单测覆盖用户名/openid | ☐ |
| F32 | 角色筛选（全部/总管理员/管理员/普通用户）与搜索叠加 | ☑ 真实列表角色=owner 时 1 条 | ☐ |
| F33 | 看板 tab 在首页和我的之间；三范围切换；概览 5 数正确 | ☑ 真实数据：全校 24/19/7/0/5；沙河 8/5（`v2-stats-real.jpg`） | ☐ |
| F34 | 绝育浅绿/深绿进度条、`n/总数`、右侧比率；现存分母排除失踪+喵星 | ☑ 13/24=54%、10/19=53%（`v2-stats-real.jpg`） | ☐ |
| F35 | 领养蓝色进度条、`n/总数`、比率 | ☑ 7/24=29%（`v2-stats-real.jpg`） | ☐ |
| F36 | 性别公/母/未知图标 + 数量 + 占比 | ☑ 13/6/5，54%/25%/21%（`v2-stats-real.jpg`） | ☐ |
| F37 | 本月 5 项按时间戳正确；月初边界正确 | ☑ 新增 24，领养/绝育/失踪/喵星 0（存量猫无历史时间戳，符合「不迁移历史」）；月界单测覆盖 | ☐ |
| F38 | 品种分布只显示有猫的品种，数量降序；未知不显示 | ☐ 线上 24 只猫都未填品种，当前为空；mock 数据下 7 个品种按数量降序正常（`v2-stats-mock4.jpg`） | ☐ |
| F39 | 列表/详情星形收藏，收藏数正确；未登录跳登录 | ☑ 详情点赞右侧星形实心、数字 1（`v2-detail-favorite.jpg`） | ☐ |
| F40 | 我的收藏入口；页顶总数；西土城/沙河/纪念墙切换；卡片/详情与首页一致 | ☑ 页顶「已收藏 4 只猫」、三 tab、卡片同首页（`v2-fav-memorial-filters.jpg`）；纪念墙只显示喵星收藏（`v2-fav-memorial-fav.jpg`） | ☐ |
| F41 | 详情取消→返回消失；未返回可点回；列表取消立即消失 | ☑ 收藏页列表取消后 cats/total 归 0（接口 + 页面状态验证） | ☐ |
| F42 | `getAiSnapshot` 结构正确且无敏感字段；`aiAsk` 仍占位 | ☑ 24 只猫、stats 同看板；JSON 不含 location/fileId/uploader/openid | ☐ |
| F43 | 新增文案 zh/en 完整，切换即时生效 | ☑ 看板 EN 文案 / tabBar Home/Data/Me（`v2-stats-en.jpg`）；434/434 keys（v2.1 后 436/436） | ☐ |
| F44 | 回归 F1–F25 关键流程 | ☐ 单测 350 全过；登录/列表/详情/评论/审批关键路径待真机回归 | ☐ |
| F45 | 空态/错误态/加载态：无猫、无收藏、无用户、网络失败可重试 | ☑ 收藏空态、看板加载失败/重试、用户搜索空态 | ☐ |
| F46 | 首页筛选新增「失踪」「返回喵星」两组（已/未），可与搜索、校区 tab、其它筛选叠加；收藏页面板 6 组完全一致 | ☑ 首页面板 6 组、喵星筛选出灰卡、失踪筛选出「小弹」（`v2-filter6-panel2.jpg` / `v2-filter6-catstar-list.jpg` / `v2-filter6-missing-empty.jpg`）；收藏页面板同 6 组（`v2-fav-filter-panel.jpg`） | ☐ |
| F47 | 收藏页新增「纪念墙」tab：只显示已收藏的喵星猫；灰卡/角标与首页一致；无数据显示「纪念墙上还没有猫咪」 | ☑ 收藏「年糕」后纪念墙显示灰卡 + 「返回喵星」角标（`v2-fav-memorial-fav.jpg`）；取消收藏后空态「纪念墙上还没有猫咪」 | ☐ |
| F48 | 收藏页搜索、筛选、排序与首页完全一致；排序切「最新」后服务端按 `createdAt` 重排；切 tab/切语言后条件保留 | ☑ 搜索「西特」=1；+绝育=已仍=1（`v2-fav-search-filter.jpg`）；排序「最新」顺序 奶油→小八嘎→西特乐（`v2-fav-sort-newest.jpg`）；EN 面板 Missing/Cat Star（`v2-filter6-en-panel.jpg`） | ☐ |

## v2 自动化记录

- 单测：`cd cloudfunctions/api && node --test tests/*.test.js` → **350/350 pass**（基线 203，新增 147）
- i18n：`node scripts/check-i18n.js` → **OK，zh 434 / en 434 keys**
- 品种一致性：`node scripts/check-breeds.js` → **OK，39 个 key 云端/客户端一致，含未知共 40 项**
- JS 语法：全部 `node --check` 通过
- 云函数部署：`execution_success`（75 files / 126.5 KB），`getStats` / `favorite` / `unfavorite` / `getCat.relations` / `listCatOptions` / `getAiSnapshot` / `ensureCollections` 已在真实环境调用通过
- 测试数据：临时猫 `v2关系测试A/B` 已软删并硬删，`cat_relations` / `cat_favorites` 已清空；测试收藏已取消

## v2.1 增补验收（2026-11-17 晚）

owner 反馈：首页筛选增加「是否失踪 / 是否返回喵星」；收藏页增加纪念墙与搜索、筛选、排序（逻辑与首页完全一致）。

| 编号 | 结果 | 证据 |
|---|---|---|
| F46 | 首页筛选 6 组：性别 / 品种 / 绝育 / 领养 / 失踪 / 返回喵星；「返回喵星=已」筛出灰卡与「返回喵星」角标；「失踪=已」筛出「小弹」（灰色标签）；收藏页筛选面板同 6 组 | `v2-filter6-panel2.jpg`、`v2-filter6-catstar.jpg`、`v2-filter6-catstar-list.jpg`、`v2-filter6-missing-empty.jpg`、`v2-fav-filter-panel.jpg` |
| F47 | 收藏页出现「西土城 / 沙河 / 纪念墙」三 tab；收藏喵星猫「年糕」后，纪念墙只显示该猫（灰卡 + 角标）；取消收藏后回到「纪念墙上还没有猫咪」空态 | `v2-fav-memorial-filters.jpg`、`v2-fav-memorial-fav.jpg` |
| F48 | 收藏页搜索「西特」=1 条；叠加「绝育=已」仍=1；排序赞最多 → 最新，顺序由「西特乐 / 奶油 / 小八嘎」变为「奶油 / 小八嘎 / 西特乐」；EN 文案 Missing / Cat Star / Memorial / My favourites | `v2-fav-search-filter.jpg`、`v2-fav-sort-newest.jpg`、`v2-fav-en.jpg`、`v2-filter6-en-panel.jpg` |

**实现**：`listFavorites` 新增 `sort`（likes 默认 / newest，与 `listCats` 同口径）；收藏页复用 `utils/filter.js`（新增 missing/catStar 两组）、`utils/filter-panel.js`（面板装配）、`utils/cat-list.js`（tab→搜索→筛选）与 `styles/list-toolbar.wxss`（工具条/面板样式），确保两页逻辑与视觉一致。

**自动化**：单测 **362/362**（新增 12 条：筛选 2、列表查询 3、面板装配 3、排序归一化 1、listCats 非法 sort 1、收藏 campus+sort 1、收藏排序 1）；i18n **436/436**；品种一致性 OK；全部 JS `node --check` 通过。云函数已重新部署（78 files / 134.6 KB，`execution_success`）。模拟器 console 无 error/warn。

**测试数据**：为验证纪念墙临时收藏「年糕」，验后已取消；收藏总数回到 4，`cat_favorites` 无新增残留。

## v2.2 增补验收（2026-11-17 晚）

owner 反馈：详情页照片太多导致下方内容难找；需要照片 3 行折叠 + 独立照片墙（按月分组/筛选/放大），并支持上传照片选择拍摄月份。

| 编号 | 结果 | 证据 |
|---|---|---|
| F49 | 详情页照片墙最多 3 行：管理员 2 列显示 6 张、普通用户 3 列显示 9 张；7 张（管理员）时出现「展开全部 7 张 ›」，6 张时无按钮；点按钮进入照片墙页；照片墙只收真实照片，占位图不出现；管理员可在照片墙对任意照片「设为封面/删除」 | `v2-2-detail-collapsed3.jpg`、`v2-2-detail-admin7b.jpg`、`v2-2-gallery-manage-menu.jpg` |
| F50 | 照片墙顶部「西特乐 / 共 11 张照片」；按月倒序分组，标题「2026年11月」「2025年3月」；点格子全屏预览 1/11；顶部月份 chips 可多选（全部 / 2026-11 / 2025-3），选中后只显示对应分组 | `v2-2-gallery-multimonth2.jpg`、`v2-2-gallery-filter-one.jpg`、`v2-2-gallery-filter-two.jpg`、`v2-2-gallery-preview2.jpg` |
| F51 | 详情「上传照片」进入独立上传页（给猫名 + 拍摄时间 + 选择照片）；选好照片后点上传 → 进度 → 成功 toast → 自动回详情；新建猫表单可选拍摄月份；真实接口上传 `takenMonth=2025-03` 后照片归到 2025年3月；审核中心列表与审核详情显示「2025年3月」；存量 16 只猫 / 45 张照片已补 2026-11（二次执行 0 更新） | `v2-3-upload-page.jpg`、`v2-3-upload-picked.jpg`、`v2-3-uploading.jpg`、`v2-3-upload-done.jpg`、`v2-2-submit-month2.jpg`、`v2-2-audit-month.jpg`、`v2-2-review-month.jpg`、`v2-2-gallery-upload-month.jpg` |

**实现**：`Photo.takenMonth='YYYY-MM'`；`lib/photo-month.js`（UTC+8 当前月、格式/未来校验、兜底）；`uploadPhoto` / `submitCat` 接收月份；`projectPhoto` 暴露；owner-only `backfillPhotoMonths` 迁移；客户端 `utils/photo-month.js`（分组/筛选/折叠边界）+ `pages/gallery`；详情/提交页月份 picker；审核页月份展示。

**自动化**：单测 **378/378**（v2.2 新增 16 条）；i18n **455/455**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（82 files / 140.4 KB，`execution_success`）。

**测试数据**：临时把「西特乐」1 张照片改为 2025-03 验证分组/筛选后已恢复 2026-11；临时待审照片（2025年3月）已在审核页驳回删除；临时上传照片已删除；线上照片恢复 11 张、全部 2026-11。

## v2.3 增补验收（2026-11-17 晚）

owner 反馈：我的提交里待审核内容点不进去、不能改；审核中心三类分组不直观；初始化集合按钮不应出现在用户界面；另外详情页折叠照片需要显示拍摄年月。

| 编号 | 结果 | 证据 |
|---|---|---|
| F52 | 我的提交列表混排「添加新猫 / 添加照片 / 待审编辑」三种类型与「待审核 / 已通过 / 已驳回」状态；顶部搜索（猫名/提交人）+ 类型/状态筛选；筛选空态正确 | `v2-4-my-list.jpg`、`v2-4-my-pending.jpg` |
| F53 | 待审新猫可进「提交详情」查看全部内容；「编辑并重新提交」回填全部字段/关系/照片，改名+改简介后保存 → 同一条记录变为 pending、管理员审核中心仍只有同一条；待审照片可「更换照片」，同 photoId 原位替换文件与拍摄月份 | `v2-4-my-detail.jpg`、`v2-4-my-edit2.jpg`、`v2-4-my-detail-updated.jpg`、`v2-4-my-photo-replaced2.jpg` |
| F54 | 审核中心改为一条条平铺，开头类型徽标（添加新猫/添加照片/待审编辑）；搜索猫名/提交人；可按审核类型、提交用户筛选；新猫/编辑行可直接通过/驳回；用户管理不再显示「初始化新集合」 | `v2-4-audit-flat.jpg`、`v2-4-audit-flat2.jpg`、`v2-4-audit-filter-empty.jpg`、`v2-4-users-no-init.jpg` |
| 附带 | 详情页照片右上角悬浮拍摄年月（折叠的 3 行也能看到） | `v2-4-detail-photo-month.jpg` |

**实现**：`listMySubmissions` / `listPending` 增加扁平 `items`（类型/提交者/缩略图/拍摄月）；新增 `getMySubmission`、`updateMySubmission`（同一条待审新猫重提）、`replaceMyPendingPhoto`（同 photoId 替换）；`utils/submission-filter.js` 统一搜索/筛选；新增 `pages/my-submission`；`pages/submit` 支持 `from=my` 全量编辑；`pages/photo-upload` 支持 `replacePhotoId`；`pages/audit` 扁平列表 + 类型/用户筛选。

**自动化**：单测 **389/389**（v2.3 新增 11 条）；i18n **489/489**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（84 files / 146.5 KB，`execution_success`）。`ensureCollections` 已执行：`created: []`，`cat_favorites` / `cat_relations` 均已存在。

**测试数据**：临时待审猫「测试待审猫改」「有图待审猫」「无图待审猫」已硬删除；西特乐临时待审照片（2025-04）已从 photos 移除；线上照片恢复原有 20 张；console 无 error/warn。

**owner 追加反馈修复（2026-11-17）**：重新编辑待审新猫时，原提交已有照片却还能再添加一张。已改为「原有照片只能点击更换或删除，不能再新增；原来没照片才可添加一张」，前端隐藏添加入口、服务端拒绝追加（`err.photo.replaceOnly`）。验证：有图待审猫编辑页无「选择照片」入口、点原图更换后保存仍只有 1 张且 photoId 不变；无图待审猫可正常添加 1 张。截图 `v2-4-bugfix-existing-photo2.jpg`。

## v2.4 增补验收（2026-11-17 晚）

owner 反馈：① 重新编辑待审提交时，如果先把最初提交的照片删掉，就再也没有「重新选择照片」的入口；② 普通用户提交后无法删除自己的提交，未审核/被驳回的提交应可删除，删除后管理员审核中心也不再出现。

| 编号 | 结果 | 证据 |
|---|---|---|
| F55 | 有原照片时编辑页只显示原图格子（点图更换、右上角 × 删除），无添加入口、无月份行；点 × 删光后**重新出现「+ 选择照片」**与拍摄月份行；重新选图 → 预览 + 更换/移除；保存后数据库仍只有 1 张照片（新 fileId、`status=pending`），被替换的旧照片文件已从云存储删除；保留原图又传新图仍被服务端 `err.photo.replaceOnly` 拒绝 | `v2-5-photo-existing.jpg`、`v2-5-photo-deleted-add.jpg`、`v2-5-photo-repick-preview.jpg` |
| F56 | 我的提交列表每条待审/被驳回条目都有「删除」按钮，已通过没有；详情页有「删除提交」按钮，点击弹二次确认。删除待审新猫 → 整条记录从 `cats` 移除、列表立即消失、审核中心待审数减少且不再出现；删除被驳回新猫 → 记录移除；撤回待审编辑 → `pendingEdit=null`、已通过档案保持；删除待审照片 → 只移除该张，档案与其它照片不变；删除后审核中心只剩真实用户的 2 条待审 | `v2-5-my-list-delete.jpg`、`v2-5-submission-detail-delete.jpg`、`v2-5-audit-after-delete.jpg` |

**实现**：服务端 `updateMySubmission` 照片改为**单槽位**（保留列表为空时允许新增一张；保留原图又追加仍拒绝）；新增 `deleteMySubmission`（按类型整条删新猫 / 撤回待审编辑 / 删单张待审照片，含归属与状态校验、照片文件与关系清理），`getMySubmission` / `listMySubmissions` 下发 `canDelete`。客户端新增 `utils/photo-edit.js`（`photoEditState` / `photoSubmitParams`）；`pages/submit` 用槽位状态控制原图/预览/添加入口/月份行；`pages/my` 行内「删除」、`pages/my-submission`「删除提交」，均为二次确认。

**自动化**：单测 **406/406**（v2.4 新增 17 条：删图后重选、槽位上限、删除提交各类型/权限/状态、客户端照片槽位纯函数）；i18n **497/497**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（86 files / 151.3 KB，`execution_success`）。模拟器 console 无 error/warn。

**测试数据**：临时插入 5 条测试提交（待审有图/待审无图/被驳回/待审编辑/待审照片）用于验收，验后全部删除；线上「西特乐」照片恢复 20 张；审核中心仅剩真实用户 2 条待审。体验版按要求**未上传**。

## v2.5 性能优化验收（2026-11-17 晚）

owner 反馈：普通用户修改并重新提交后，「加载中」转得特别久（等到退出仍在转），要求排查是否死循环，并优化添加猫咪、修改提交、上传图片等环节速度。

**根因**：不是死循环，而是照片上传体积过大 + 上传/接口无超时兜底。用 1.45MB 测试图复现：旧压缩策略（最多两档、质量 80→60）最终仍上传 **1.08MB**，模拟器上传耗时 **41.5s**；期间只有「加载中」，用户感知就是卡死。

| 编号 | 结果 | 证据 |
|---|---|---|
| F57 | 逐级压缩后同一张 1.45MB 测试图压缩到 **115.7KB**（提交单张）/ **263KB**（批量），模拟器上传 **1.9–2.3s**；选图后立即后台压缩上传，预览下显示「正在压缩照片… / 正在上传照片… / 照片已上传，提交更快」；重新提交（照片已就绪）从点提交到离开页面 **2.78s**（`updateMySubmission` 828ms）；新猫提交（照片+档案）**2.70s**（upload 1.87s + `submitCat` 712ms）；批量上传 3 张 3 路并发，上传 1.9/3.5/4.5s、登记接口 0.5–0.65s，整体 8.6s；压缩回调不返回 4s 超时退回原图、上传 45s 超时提示重试、云函数 20s 超时提示网络异常，均不再永久「加载中」 | `v2-6-photo-preuploaded.jpg`、`v2-6-upload-parallel.jpg` |

**实现**：

- `utils/image.js`：逐级压缩（质量 80/60/45/35 × 长边 1600/1280/1024/800，命中目标即停）；提交单张目标 250KB/硬上限 700KB/长边 1280，批量目标 350KB/硬上限 800KB/长边 1600；`compressImage` / `getImageInfo` / `getFileInfo` 全部超时兜底。
- `utils/async.js`：`withTimeout`、`mapWithConcurrency`；`utils/upload.js`：`uploadCloudFile`（45s 超时 → `err.photo.uploadTimeout` 可重试提示）；`utils/api.js`：云函数调用 20s 超时 → `err.network`。
- `pages/submit`：选图即后台上传（预览下显示阶段状态），提交时复用已传结果；提交 loading 分「压缩/上传/提交」三段；关系未改动时不再随 `updateMySubmission` 发送 `relations`；页面退出时清理未提交的已上传文件。
- `pages/photo-upload`：批量上传改为 3 路并发 + 进度 `n/N`。
- `app.js`：已登录启动时静默 `ping` 预热云函数；服务端 `submitCat` 同名校验与关系校验并行。
- i18n：新增「压缩/上传/已就绪/提交/上传超时」等 6 个中英文案。

**自动化**：单测 **425/425**（v2.5 新增 19 条：压缩逐级命中/压缩 API 不可用/回调不返回超时兜底、上传成功/失败/超时、云函数调用成功/业务错误/网络/超时、并发执行顺序与并发数）；i18n **503/503**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（90 files / 155.8 KB，`execution_success`），`ping` 真实调用 558ms 返回。

**测试数据**：临时待审猫 `v25-test-speed`、已通过猫 `v25-test-upload`、新建猫 `v25测试-新建速度` 已删除；测试上传的 10 个云存储文件已清理；线上「西特乐」照片恢复 20 张；审核中心仅剩真实用户待审；模拟器 console 无 error/warn。体验版按要求**未上传**。

## v2.6 审核可见性与批量审核修复验收（2026-11-18 凌晨）

owner 反馈 4 个问题：① 普通用户上传待审照片后，其他普通用户/管理员/创建者在猫咪详情都能看到这些待审照片；② 管理员只能一张一张审核照片，效率低；③ 审核中心与我的提交的筛选标签不对、点击不灵敏（选「待审编辑」下面还是全部类型）；④ 审核详情里照片上传者显示成「乐乐饲养员」，实际是别人上传的。

**根因**：

1. `project.photoVisible` 对待审照片放行了管理员（`isAdmin` → 可见），且审核详情复用公开 `getCat`，没有「审计读取」与「公开浏览」的区分。
2. 一次批量上传的每张照片都是独立审核条目，没有批次概念；审核详情只支持单张。
3. 页面在 `setData` **之前**用 `this.buildTabs()` 读旧 `typeFilter` 生成 tabs，高亮永远慢一拍（选 A 高亮 B、按 B 过滤），而且 chip 只有约 24px 高、用户筛选还在横向 `scroll-view` 里，点击容易被滚动手势吃掉。
4. 审核详情上传者用 `photo.uploaderNickname`，该字段只在用户设置过自定义昵称时才有值；为空时错误地回退到「同一只猫其他照片的上传者昵称」（别人的已通过照片由乐乐饲养员上传）。

| 编号 | 结果 | 证据 |
|---|---|---|
| F58 | 待审照片仅上传者本人可见：owner 公开看「西特乐」照片墙 22 张、0 张待审（修复前 23 张含待审）；上传者 zqy01 自己看 23 张（含 1 张待审）；其他普通用户 zqy03 看 22 张；管理员审核详情才能读到待审照片 | `v2-7-gallery-no-pending.jpg` |
| F59 | 一次提交批量审核：zqy01 用同一 `batchId` 上传 3 张 → 审核中心只出现 1 条「添加照片 · 共 3 张照片」；详情页 3 张网格，可点选/全选/取消全选、「放大」看大图；选 2 张点「通过」→ 这 2 张通过、页面刷新只剩 1 张待审；再处理最后 1 张后条目消失；再传 2 张测试「驳回 1 张」→ 剩余 1 张继续待审（v2.7 起驳回照片保留为「已驳回」供上传者查看/删除） | `v2-7-audit-group.jpg`、`v2-7-batch-select.jpg`、`v2-7-batch-reviewed.jpg` |
| F60 | 筛选 chips：审核中心点「待审编辑」→ 高亮立即切到该 chip、列表变 0 条并显示「筛选出 0 条」；点「添加照片」→ 2 条；点提交用户 chip → 用户筛选生效。我的提交（zqy01）：点「添加照片」→ 只剩 1 条照片提交且高亮切换；切「已驳回」→ 只剩菲尔米诺 | 同批截图 |
| F61 | 审核详情上传者：zqy01 上传、未设自定义昵称的照片，审核列表与详情都显示「铲屎官_3966」（修复前详情显示「乐乐饲养员」） | `v2-7-uploader.jpg` |

**实现**：

- 后端：`photoVisible` 改为 pending 仅 `uploaderId === viewerId` 可见（不再对管理员放行）；`projectCat` 增加 `audit` 模式（仅管理员），`getCat({audit:true})` 返回全部照片并按 `uploaderId` 解析 `uploaderName`；`uploadPhoto` 保存 `batchId`；`listPending` 照片条目按 `batchId` 分组（历史数据按「猫+上传者」合并，返回 `groupId/photoIds/photoCount`，`counts.photos` 按条目数）；新增 `getPhotoReview`（管理员读取一次提交的待审照片 + 真实上传者）与 `reviewPhotos`（批量通过/驳回、未选中保留、驳回清理文件、全部审完条目消失）；旧 `approvePhoto`/`rejectPhoto` 复用同一实现。
- 前端：`utils/chips.js` 显式 active 重建筛选 chips；`utils/photo-review.js` 多选/全选纯函数；`utils/batch-id.js` 批次号；审核列表照片条目显示「共 N 张照片」并跳批量审核；审核详情照片改为多选网格（放大/全选/批量按钮/部分审核后刷新剩余）；我的提交筛选 chips 同步修复；批量上传页同批带同一 `batchId`。
- i18n：新增「共 N 张照片 / 筛选出 N 条 / 全选 / 取消全选 / 已选 / 放大 / 批量通过确认 / 批量驳回确认 / 部分审核提示 / 审核中 / 无选择 / 非法批次」等中英文案。

**自动化**：单测 **447/447**（v2.6 新增 22 条：待审照片可见性 5 条、批量分组/批量审核 12 条、筛选 chips 与批量多选纯函数 4 条、批次号 1 条）；i18n **517/517**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（94 files / 165.2 KB，`execution_success`）。模拟器端到端使用 owner + 测试账号 zqy01/zqy03 验证；console 无 error/warn。

**测试数据**：临时猫「批量审核测试猫」及其 3 张照片、2 批待审照片已清理（软删除猫 + 删除云存储文件）；zqy01 上传到「西特乐」的 1 张测试待审照片已删除；「西特乐」恢复 22 张照片、0 张待审；审核中心待审 0 条。体验版按要求**未上传**。

## v2.7 我的提交照片分组与删除验收（2026-11-18 凌晨）

owner 反馈：普通用户一次上传多张照片后，提交列表还是一张图一条；希望改成和审核中心一样，点开能看到这次上传的几张照片和每张的审核状态（已通过/已驳回漂浮显示、待审无角标），未审核和已驳回的可以单选/多选/全选删除，已通过不能删；只要这组有一张已通过就不能整组删，只能逐张删；完全没有已通过时可以直接删除整条提交。

**根因/设计**：

1. 之前照片提交按「张」平铺；审核驳回直接把照片从档案删除，上传者看不到「已驳回」，也无法自行清理。
2. 「整组删除」需要区分组内是否有已通过照片，因此上传者视角需要和审核中心一致的分组（`batchId`）与每张状态。

**实现**：

- 服务端：照片「驳回」改为置 `status=rejected`（保留照片与文件，公开页面与审核中心都不再展示），上传者可在「我的提交」里看到「已驳回」并删除；`photoVisible` 进一步隐藏 rejected。
- `listMySubmissions` 照片提交按 `batchId` 分组（历史数据单张成组），只展示仍有待审/已驳回照片的分组，返回 `photoIds / deletableIds / photoCount / approvedCount / rejectedCount / pendingCount / canDelete`（`canDelete = approvedCount === 0`）。
- 新增 `getMyPhotoSubmission`（仅本人照片，返回每张状态 + `canDelete`）；`deleteMySubmission` 支持 `photoIds` 批量删除待审/已驳回照片（混入已通过会整批拒绝、文件尽力清理、封面回退），待审新猫照片仍随整条提交管理。
- 前端：新增 `pages/my-photos`（照片提交详情）：每张角标「已通过 / 已驳回」、待审无角标；未通过照片可多选/全选；底部「删除所选」；整组没有已通过时多一个「删除整条提交」。我的提交列表照片行显示「共 N 张照片」并跳该页；行内「删除」= 删除整组未通过照片。

| 编号 | 结果 | 证据 |
|---|---|---|
| F62 | zqy01 同批上传 3 张 → 我的提交只出现 1 条「添加照片 · 共 3 张照片」；点开显示 3 张，管理员已通过 1 张显示「已通过」、已驳回 1 张显示「已驳回」、待审 1 张无角标；顶部显示「已通过 1 / 已驳回 1」 | `v2-8-photo-group-list.jpg`、`v2-8-photo-detail.jpg` |
| F63 | 该组因有 1 张已通过 → 不出现「删除整条提交」；点「全选」只选中 2 张未通过照片（已选中 2/2，已通过的那张点选无效、点击直接看大图）；删除所选后页面只剩已通过照片并提示「这组照片都已通过审核，不能再删除」，返回列表该条显示「已审核 · 共 1 张照片」（v2.8 起全部审完的批量提交保留）；审核中心对应待审照片同步消失；再测一组 2 张全待审 → 有「删除整条提交」，点击后整条消失、云存储文件删除 | `v2-8-photo-select.jpg`、`v2-8-photo-after-delete.jpg` |

**自动化**：单测 **456/456**（v2.7 新增 9 条：我的提交照片分组/计数/canDelete、getMyPhotoSubmission 权限与状态、批量删待审+已驳回、混入已通过整批拒绝、待审新猫照片不可单删、已驳回照片公开页不可见）；i18n **529/529**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（96 files / 170.6 KB，`execution_success`）。模拟器以 owner + zqy01 端到端验证（列表分组、状态角标、全选、删除所选、删除整条提交、删除后列表/审核中心同步），console 无 error/warn。

**测试数据**：临时猫「照片提交测试猫」及其 3 批测试照片、云存储文件已清理；被测试删除的 zqy01 测试照片也从「小灰」清理（该猫现有 3 张已通过照片）；审核中心待审 0 条；模拟器临时文件已删除。体验版按要求**未上传**。

## v2.8 我的提交照片状态两态验收（2026-11-18 凌晨）

owner 反馈：普通用户的照片提交审核完后在列表显示「已驳回」，但希望这里只有两种状态：**待审核 / 已审核** —— 只要这条提交里还没被删的照片有未审核的，就显示「待审核」；全部都审核完则显示「已审核」。

**实现**：

- `listMySubmissions` 照片组状态改为 `pending`（组内还有待审照片）/ `reviewed`（组内已无待审照片，其余全部通过或已驳回都算审核完），不再下发 `rejected/approved` 作为照片组状态。
- 批量上传的照片组**审核完成后仍保留在「我的提交」**（显示「已审核」），不会因为全部通过而消失；历史单张上传（无 `batchId`）仍只在还有待审/已驳回照片时展示，避免历史已通过照片堆满列表。
- `pages/my` 状态字典与筛选增加 `reviewed`（已审核）chip，新增 `.status-reviewed` 样式；「已通过 / 已驳回」仍用于新猫提交与待审编辑。

| 编号 | 结果 | 证据 |
|---|---|---|
| F64 | zqy01 的「小灰」两组照片（2 张 / 3 张，已全部通过）在列表显示「已审核」并保留（修复前全部通过会消失）；新建一组 2 张待审照片显示「待审核」；管理员通过 1 张、驳回 1 张后刷新 → 该组变为「已审核」（不再显示已驳回）；进入详情仍能看到每张「已通过 / 已驳回」；删掉已驳回那张后列表仍为「已审核 · 共 1 张照片」；状态筛选「已审核」只命中 reviewed，不会误命中新猫的已通过/已驳回 | `v2-9-my-photo-status.jpg`、`v2-9-my-photo-reviewed.jpg`、`v2-9-photo-detail.jpg` |

**自动化**：单测 **457/457**（v2.8 新增 1 条：照片两态 + 「已审核」筛选不误命中已通过/已驳回）；i18n **530/530**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（96 files / 171.0 KB，`execution_success`）。模拟器以 zqy01 端到端验证列表两态、状态筛选、详情状态与删除后状态保持，console 无 error/warn。

**测试数据**：临时猫「状态测试猫」及其 2 张测试照片/云存储文件已清理；「小灰」保留 5 张已通过照片（用户真实上传）；审核中心待审 0 条；模拟器临时文件已删除。体验版按要求**未上传**。

## v2.9 并发上传丢照片修复验收（2026-11-18 凌晨）

owner 反馈：一次提交上传了 9 张照片，猫咪详情只显示 8 张；并追问不同角色上传是否都有这个问题。

**根因**：v2.5 为提速把客户端上传改成 3 路并发，但云函数 `uploadPhoto` 仍是「读整条 `cats.photos` → 追加一张 → 整个数组写回」。两个上传请求同时读到同一份旧数组时，后写回的把先写回的照片覆盖掉，照片静默丢失；管理员/创建者上传走同一段代码，所以**所有角色都有这个问题**。审核、删除、替换照片同样是整段读-改-写，和并发上传交错时也会丢照片。

**修复**：

- `uploadPhoto` 追加照片改为云数据库原子操作 `db.command.push`（并原子自增 `photosVersion`），不再读-改-写整个数组。
- 新增 `lib/cat-store.js`：以 `photosVersion` 为版本号的乐观锁 `mutateCat`（冲突自动重读重算重试，最多 6 次）与原子追加 `appendPhoto`；审核（`reviewPhotos`/`approvePhoto`/`rejectPhoto`）、删除照片、删除我的照片提交、替换待审照片、编辑我的提交、审核通过/驳回提交、`backfillPhotoMonths` 全部改走乐观锁。
- 上传页部分失败后点「重试」沿用同一个 `batchId`，重传照片仍归入同一次提交（审核中心不会再裂成两条）。
- 新增 `err.common.busy`（操作太频繁，请稍后重试）文案；老数据没有 `photosVersion` 时按「字段不存在」做首次版本条件。

| 编号 | 结果 | 证据 |
|---|---|---|
| F65-1 | 真实云函数并发验证：以 owner 身份对「大白」（无照片的已通过猫）同时发 9 个 `uploadPhoto`（3 路并发上传的真实压力），9 个全部返回 ok，DB 照片数组 **9 张**、`photosVersion=9`、封面指向真实照片 — 修复前同类请求会互相覆盖 | `v2-9-concurrent-upload.jpg`（详情页「共 9 张照片」）；DB 查询 9 张 |
| F65-2 | 普通用户（zqy01）并发验证：同时对「煤球」发 9 个 `uploadPhoto`，9 个全部 ok 且全部 `pending`，DB 照片数组 **9 张**、`photosVersion=9` — 普通用户与管理员同一条链路，都有并发保护 | DB 查询 9 张待审 |
| F65-3 | 审核与上传并发：对「煤球」9 张待审并发执行「通过 2 张」+「再上传 1 张」，结果 **2 张 approved + 8 张 pending = 10 张**，新上传照片存在、`photosVersion=11`，审核写回没有覆盖新照片 | DB 查询 10 张（2 approved / 8 pending） |
| F65-4 | 并发删除：对两只测试猫共 19 张照片同时发 `deletePhoto`，19 个全部成功，最终两只猫 `photos=[]`、封面回退为空 — 删除路径的乐观锁重试在真实云函数下生效 | DB 查询 photos=0 |

**测试**：单测 **462/462**（新增 5 条并发回归：普通用户/管理员 9 张并发上传全落库、审核/删除/替换与并发上传交错不丢照片；内存假 db 增加读/写延迟稳定复现竞态，修复前该测试 9 张只落 1 张）；i18n **531/531**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（98 files / 177.6 KB，`execution_success`）。

**测试数据**：「大白」「煤球」上的 19 张测试照片已全部删除（复用已有云存储文件，无新增/遗留文件），两只种子猫恢复 `photos=[]`、封面为空；模拟器已返回首页。

## v2.10 照片墙批量删除 + 详情页「查看全部」常显验收（2026-11-18 凌晨）

owner 需求：猫咪详情页照片虽然最多显示 3 行，但**不论有没有超过 3 行**，照片下方都要有「展示全部」按钮，点进去仍是原来的照片墙；管理员/总管理员在展开后的全部照片页可以**批量删除照片**（选择按钮进入选择模式、逐张选择、全选/取消全选、删除按钮只在选中后可用、确认后删除）；普通用户仍然没有删除功能。

**实现**：

- `pages/detail`：「查看全部/展开全部」按钮改为只要有照片就显示（≤3 行文案「查看全部 N 张」，>3 行「展开全部 N 张」），点击进入同一照片墙页 `pages/gallery`。
- `pages/gallery`（仅 admin/owner 显示「选择」）：
  - 点「选择」进入选择模式，照片逐张点选/取消，右上角出现勾选圈；
  - 底部操作条：全选/取消全选（跟随当前月份筛选）+ 已选数量 + 「删除所选」；**未选照片时删除按钮置灰不可点**，选中后变红可点；
  - 点删除弹确认框「确定删除选中的 N 张照片？删除后不可恢复。」，确认后调用新 action `deletePhotos` 批量删除，成功后提示「已删除 N 张照片」并退出选择模式、刷新列表。
- 服务端新增 `deletePhotos`（仅 admin/owner）：一次最多 100 张、去重、不存在的 id 幂等跳过；走 `photosVersion` 乐观锁（与并发上传/审核交错不丢照片）、删除后封面回退、云存储文件分批清理；普通用户直调接口 FORBIDDEN，空选择 VALIDATION。
- 纯逻辑抽到 `utils/photo-select.js`（勾选/全选/取消全选/已选判断）并补单测。

| 编号 | 结果 | 证据 |
|---|---|---|
| F66-1 | 「团子」只有 4 张照片（未超过 3 行）时，详情页照片下方仍显示「查看全部 4 张 ›」；点击进入照片墙，照片按月份分组展示 | `v2-10-detail-view-all.jpg` |
| F66-2 | 照片墙右上角出现「选择」（普通用户 `isAdmin=false` 时该元素不渲染）；点「选择」进入选择模式：每张照片出现勾选圈，底部出现「全选 / 已选 0 张 / 删除所选」，未选时「删除所选」为置灰不可点状态 | `v2-10-gallery-select-mode.jpg`；`isAdmin=false` 时 `#btn-gallery-select` 查询无此元素 |
| F66-3 | 逐张点选 2 张 → 勾选圈变绿、已选 2 张、「删除所选」变红可点；点「全选」→ 4 张全选、按钮变为「取消全选」，再点一次取消全选回 0 张 | `v2-10-gallery-selected.jpg`、`v2-10-gallery-select-all.jpg` |
| F66-4 | 选中 2 张点「删除所选」→ 确认框（mock 确认）→ 列表变「共 2 张照片」、退出选择模式；DB 照片 4→2，对应 2 个云存储文件已删除（其余 2 个保留）；再次全选删除剩余 2 张 → DB `photos=[]`、云存储目录清空、详情页显示空态 | `v2-10-gallery-after-delete.jpg`；DB/云存储查询 |
| F66-5 | 普通用户：照片墙无「选择」入口（wxml `wx:if="{{isAdmin}}"`）；直接调用 `deletePhotos` 返回 `FORBIDDEN err.FORBIDDEN`，照片与文件均不变（单测覆盖） | 单测 `delete-photos.test.js` |

**自动化**：单测 **474/474**（v2.10 新增 12 条：`deletePhotos` 批量删多张/封面回退/文件清理/普通用户 FORBIDDEN/空选择/猫不存在/部分 id 幂等/与并发上传交错 + 客户端选择纯逻辑）；i18n **541/541**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（101 files / 181.9 KB，`execution_success`）。

**测试数据**：团子的 4 张测试照片及其云存储文件已全部删除（团子恢复 `photos=[]`）；测试中复用自西特乐的 2 个云存储文件被删除后，已清理西特乐上对应的 2 条失效记录（西特乐现有 20 张有效照片，文件与记录一一对应）；其它测试猫均已恢复 `photos=[]`。体验版按要求**未上传**。

## v2.11 未登录入口收紧验收（2026-11-18 凌晨）

owner 反馈：未登录时「请先登录」页和「登录」页底部 tabBar 仍然存在且可点、登录页左上角返回箭头也可点，未登录用户能绕过登录页操作；「请先登录」页顶部标题应显示「登录」而不是「我的」。

**实现**：

- `pages/me` 未登录：底部 tabBar 收起（`syncTabBarVisibility(false)`），导航标题由 `me.title`「我的」改为 `login.title`「登录」；登录后恢复「我的」+ tabBar。
- `pages/login` 未登录：`nav-bar show-back=false` 隐藏返回箭头，并防御性 `wx.hideTabBar`；登录成功 reLaunch 首页，首页/数据 tab 页 `onShow` 主动 `showTabBar` 恢复底部导航。
- 退出登录直接 reLaunch 登录页，登录页同样无返回箭头/无 tabBar，避免退出后绕过登录页点 tab 或返回。
- 纯逻辑抽到 `utils/access.js`（`meNavTitleKey` / `shouldHideTabBar` / `shouldShowBackOnLogin`）与 `utils/tabbar.js::syncTabBarVisibility`，Node 环境下安全 no-op。

| 编号 | 结果 | 证据 |
|---|---|---|
| F67-1 | 清空 token + 重进「我的」：底部 tabBar 消失、顶部标题显示「登录」、页面仍显示「请先登录」+ 登录按钮；此时无法通过底部 tab 切到首页/数据 | `v2-11-loggedout-me.jpg`（页面 data `navTitleKey=login.title`） |
| F67-2 | 点「登录」进入登录页：左上角返回箭头消失（`showBack=false`）、底部 tabBar 不存在；页面 title 仍为「登录」 | `v2-11-login-no-back.jpg` |
| F67-3 | 账号 zqy01/123456 登录成功 → reLaunch 首页：底部 tabBar 恢复（首页/数据/我的均可点），「我的」页标题恢复「我的」且展示账号信息 | `v2-11-after-login.jpg`、`v2-11-me-loggedin.jpg` |
| F67-4 | 已登录「我的」页点「退出登录」并确认 → 直接进入登录页，且登录页无返回箭头、无 tabBar；随后重新登录恢复 tabBar | 模拟器运行验证；`v2-11-login-no-back.jpg` |
| F67-5 | 单测覆盖纯逻辑：未登录标题 key=login.title、登录后=me.title；未登录隐藏 tabBar；登录页未登录不显示返回箭头；Node 环境 syncTabBarVisibility 不抛错 | `client-access.test.js` |

**自动化**：单测 **478/478**（v2.11 新增 4 条：我的页标题 key、tabBar 显隐、登录页返回箭头、Node 环境 sync 不抛错）；i18n **541/541**；品种一致性 OK；全部 JS `node --check` 通过。

**说明**：本次只改客户端页面/工具函数，不改云函数接口；模拟器已用真实登录流程验证（登录→退出→再登录），console 无 error/warn。测试结束清除了模拟器本地 token（当前停留在登录页），owner 会话 token 已过期，需要重新用账号密码登录。

## v2.12 移除「待审编辑」审核流程验收（2026-11-18 凌晨）

owner 确认：审核只保留「添加新猫 / 添加照片」两类；普通用户对已通过猫的「待审编辑」整条流程移除（不是只删筛选标签）。

**实现**：

- 后端：`updateCat` 改为**仅管理员**可调（普通用户含猫的提交者 → `FORBIDDEN`）；`listPending` 不再返回 `pendingEdits`，`countPending` 的 `counts` 只剩 `{newCats, photos, total}`；`getMySubmission` / `listMySubmissions` 不再产生 `edit` 类型；`deleteMySubmission` 不再支持撤回待审编辑（已通过档案不可删）；`approve` / `reject` 删除 `pendingEdit` 分支；`project` / `cat-edit` / `seed` 移除 `pendingEdit` 字段与 `applyPendingEdit` 辅助；历史数据里残留的 `pendingEdit` 一律忽略（不投影、不计数、不进审核）。
- 前端：审核中心与「我的提交」提交类型筛选只剩「全部类型 / 添加新猫 / 添加照片」；审核详情页删除 edit 的「待审修改」前后对比；「我的提交」详情页删除编辑/撤回编辑入口；`submit` 页管理员编辑档案保留，普通用户待审编辑回填分支删除；移除 7 个编辑相关 i18n key 与对应死 CSS。

| 编号 | 结果 | 证据 |
|---|---|---|
| F68-1 | 审核中心类型 chips 只有「全部类型 / 添加新猫 / 添加照片」；同时造 1 条待审新猫 + 1 条待审照片，列表只出现这两类，无「待审编辑」徽标；`counts={newCats:1, photos:1, total:2}` | `v2-12-audit-two-types.jpg`；page data 断言 |
| F68-2 | 「我的提交」（zqy01）类型 chips 只有「全部类型 / 添加新猫 / 添加照片」；items 只出现 new / photo 两类，无 edit；已通过猫无编辑入口 | `v2-12-my-two-types.jpg`；page data 断言 |
| F68-3 | 普通用户（zqy01，含猫的提交者身份）直接调 `updateCat` 修改已通过猫「团子」→ `FORBIDDEN`，猫名仍为「团子」（未写库） | 运行结果 `{ok:false, code:"FORBIDDEN"}`；DB 查询 |
| F68-4 | 历史 `pendingEdit` 回归：带该字段的旧文档不进入审核中心/我的提交、不计数、不可撤回；`reject`/`approve` 不再处理该字段（单测覆盖） | `my-submissions.test.js`、`reject.test.js` 新增用例 |
| F68-5 | 管理员编辑已通过档案能力保留（`updateCat` 管理员分支单测通过）；新猫审核、照片审核、我的提交编辑待审新猫等原能力回归通过 | 单测 `cats-admin`/`cats-v2-handlers`/`photo-review` 等 |

**自动化**：单测 **477/477**（v2.12 移除 3 条过期用例、新增 2 条历史 pendingEdit 回归）；i18n **534/534**；品种一致性 OK；全部 JS `node --check` 通过。云函数已部署（102 files / 181.1 KB，`execution_success`）。

**测试数据**：临时待审新猫「审核类型测试猫」已删除；「团子」上的 1 条测试待审照片及其云存储文件已删除（`photos=[]`、storage 目录为空）；审核中心已恢复 0 待审；模拟器已切回 owner 会话。体验版按要求**未上传**。


## v2.13 性格标签扩展 + 代码审计修复验收（2026-11-18 凌晨）

owner 确认：标签扩到 12 个（含新增「怕人」），每只猫最多选 4 个；同一版本修复代码审计发现的问题。

**实现**

- 标签：`utils/tags.js` `TAG_DEFS` 12 条 + `MAX_TAGS=4`；服务端 `seed-data.TAG_KEYS` / `cat-edit.MAX_TAGS` 同步；i18n 新增 7 个 `tag.*`；原 5 个 key 不改名、不删除，老数据零迁移。
- 上限：前端第 5 个只 toast「性格标签最多选 4 个」；服务端返回 `VALIDATION err.cat.tagsTooMany`，不静默截断。
- 门禁：新增 `scripts/check-tags.js`（客户端/服务端 key 与顺序、MAX_TAGS、双语 tag.*、孤儿 key、原 5 个 key 冻结）并接入 CI。
- 审计修复：见下方 F70 与 PRD §3.12。

| 编号 | 结果 | 证据 |
|---|---|---|
| F69-1 | 提交表单展示 12 个标签，顺序与 PRD 一致；中文为 亲人/粘人/高冷/害羞/怕人/温顺/胆小/会凶/活泼/慵懒/好奇/贪吃，切 EN 为 Friendly/Clingy/Aloof/Shy/Fearful/Gentle/Nervous/Grumpy/Playful/Laid-back/Curious/Foodie | `v2-13-tags-form.jpg`；page data `tagOptions.length=12`、hint「最多选 4 个」 |
| F69-2 | 连点 5 个标签：只保留前 4 个，第 5 个 toast「性格标签最多选 4 个」，选中态不写入 | `v2-13-tags-limit.jpg`；page data 点击 5 次后 `form.tags=['fearful','curious','lazy','grumpy']` |
| F69-3 | 真实云函数：zqy01 提交 5 个标签 → `{ok:false,code:'VALIDATION',msgKey:'err.cat.tagsTooMany'}`；4 个标签 → 创建成功（`personalityTags` 落库 4 个） | 模拟器 `automation_evaluate` 调用结果 |
| F69-4 | 审核详情显示「怕人 / 好奇 / 慵懒 / 会凶」；同一页切 EN 显示「Fearful / Curious / Laid-back / Grumpy」；月份文案跟随语言（2026年11月 / 2026-11） | `v2-13-tags-review.jpg`、`v2-13-tags-review-en.jpg`；page data 断言 |
| F69-5 | 原有 5 个 key 的猫标签显示/编辑/保存不回归；线上 17 只猫标签数最大 4、无 >4 的历史数据 | 单测 `cat-edit`/`tags-registry`；只读 `listCats` 抽查 |
| F69-6 | 临时猫与临时照片已清理：审核中心 `counts={newCats:0,photos:0,total:0}`，测试照片及其云存储文件删除，owner 会话恢复 | `countPending`/`getCat`/`cloud_query_storage` 结果 |

**F70 审计修复回归**

| 编号 | 结果 | 证据 |
|---|---|---|
| F70-1 | 提交者删除与管理员通过并发 5 轮：要么通过成功且档案仍在（approved），要么删除成功且档案已删，绝不出现「审核成功但猫被物理删除」 | 单测 `delete-my-submission.test.js` |
| F70-2 | 待审照片 photoIds 混入已删除 id：跳过且幂等，剩余照片照删 | 单测 |
| F70-3 | 单张删照片：封面回退到剩余第一张已通过照片，并清理云存储文件（与批量删除一致） | 单测 `photo-guards.test.js` |
| F70-4 | 编辑提交关系目标失效：返回 `err.cat.relationTarget` 时名字/状态未落库（无半写） | 单测 `my-submissions.test.js` |
| F70-5 | `isNeutered/isAdopted/isInCatStar` 字符串/数字不能伪装成 true，统一归布尔 | 单测 `cat-edit.test.js` |
| F70-6 | 编辑提交/管理员改名/审核通过都做同校区同名查重（`err.cat.nameTaken`） | 单测 `cats-v2-handlers.test.js` 等 |
| F70-7 | 「我的提交」items 下发 `submitterId/submitterName`，按提交人搜索可用 | 单测 `my-submissions.test.js` |
| F70-8 | 审核详情照片先取消勾选，再切 EN/切回中文：勾选保持未选（selected=false），不会误把该照片一并审核 | 模拟器实测：before=[true] → toggle=[false] → EN=[false] → zh=[false] |
| F70-9 | token 失效冷启动：写入坏 token 后 reLaunch 首页 → 仍停留首页、token 自动刷新为 owner、`globalData.user=乐乐饲养员`（不再被踢到登录页） | 模拟器实测 |
| F70-10 | 批量上传页顶部文案中英正确：中「给 团子 上传照片」/ EN「Upload photos for 团子」 | 模拟器实测 `uploadForText` |
| F70-11 | 首页/收藏搜索不区分大小写；审核中心「未知提交人」chip 可筛到无 submitterId 的历史条目 | 单测 `client-cat-list`/`client-submission-filter` |
| F70-12 | 图片过大错误带 `err.photo.tooLarge`（不再显示「输入有误」）；压缩产物体积量不到时不按原图体积误判过大 | 单测 `client-image` |
| F70-13 | `updateTabBar` 在无 wx 的 Node 环境静默返回；`photo.processing` 文案补齐；删除 v2.12 孤儿 key `err.cat.notApproved` | 单测 `client-tabbar`；`check-i18n` 543/543 |

**自动化**：云函数单测 **496/496**；i18n **543/543**；品种一致性 OK；性格标签一致性 OK；全部 JS `node --check` 通过。云函数已部署（103 files / 184.5 KB，`execution_success`）。

**测试数据**：临时猫「标签测试猫v213」已通过 `deleteMySubmission` 删除；临时待审照片 `p_mwl35cw3_zdcj5l` 及其云存储文件已删除（`seed-cat-6 photos=[]`，storage 文件查询 404）；审核中心已恢复 0 待审；模拟器已切回 owner 会话。未执行 `reset`/`seed`，未改动用户投稿与演示猫照片。体验版按要求**未上传**。

**本轮未修复（已知限制，记录待后续）**

1. 列表/审核/我的提交仍有 100 条扫描上限：猫数 >100 时，较早创建的猫上的待审照片可能不进审核中心/我的提交，红点与列表口径也可能不一致（演示数据 17 只，不触发）。
2. 云存储孤儿：删除猫、注销账号的待审投稿、替换待审照片等路径仍可能残留文件（单张删除已在本次修复）。
3. 「更换待审照片」入口自 v2.7 起丢失，`replaceMyPendingPhoto` 不可达；用户目前只能删图重传。
4. 极端并发「取消赞」仍可能让 `likeTotal` 偏高（页面序号保护只防 UI 回退，不防重复请求）。
5. 首页列表请求与点赞/收藏并发时可能短暂回退到旧状态（收藏页已有 `invalidateLoad` 保护，首页暂无）。
6. `check-i18n` 不扫 `showStage('...')` / WXML `title-key` 这类动态 key；本次已补缺失文案，但门禁未硬化。
7. `listUsers` / `listComments` 的 100 条上限、账号注销 >100 点赞的计数回补仍未修（属已知上限）。


## v2.13.1 并发取消赞修复验收（2026-11-18 凌晨）

**问题**：同一用户同一瞬间连点两次「取消赞」，两个 `unlike` 请求都读到 `count=1`，都走「钉回 0、不扣 likeTotal」分支 → 个人计数归零，但 `likeTotal` 永久虚高 1。

**修复**：`unlike` 从「读-改-写」改为「条件自减（CAS）+ 冲突重读」——以读到的 `count` 作为 `where` 条件更新 `count-1`，只有 `updated===1` 才扣 `likeTotal`；`count<=0`、无记录、连续冲突（重试 3 次）都只返回当前值，不扣总数。不回补历史已偏高的计数，只保证今后不再新增 skew。

| 编号 | 结果 | 证据 |
|---|---|---|
| F71-1 | 单测并发用例：count=1 两个 `unlike` 并发 5 轮 → 最终 `count=0`、`likeTotal` 只减 1 | `like-unlike.test.js`（共享假 db + latency 放大竞态） |
| F71-2 | count=3 两个并发取消 → `count=1`、`likeTotal` 减 2 | 同上 |
| F71-3 | CAS 连续 3 次冲突 → 返回当前 `{count, likeTotal}`，总数不变 | 同上（注入 updated:0 的假 db） |
| F71-4 | 真实云 E2E（owner，猫「小白」）：操作前 `mine=0,total=0` → 点赞 `{count:1,likeTotal:1}` → 并发两次取消 `[{count:0,total:0},{count:0,total:0}]` → 操作后 `mine=0,total=0`（修复前会是 total=1） | 模拟器 `automation_evaluate` 结果 |

**自动化**：云函数单测 **499/499**（v2.13.1 新增 3 条并发/冲突用例）；i18n **543/543**；品种/标签一致；全部 JS `node --check` 通过。云函数已部署（104 files / 186.5 KB，`execution_success`）。

**测试数据**：只对「小白」做了一次点赞 + 两次取消，结束后 `myLikeCount=0`、`likeTotal=0`，与操作前一致；未改照片/用户数据，未跑 `reset`/`seed`。体验版未上传。

## v2.13.2「我的提交」照片移除修复验收（2026-11-18）

**问题**（owner 真机截图）：普通用户编辑待审/被驳回的新猫提交时，点原照片换成新图后点「移除」，被替换的原照片又显示出来；需求是移除后槽位清空、回到「+ 选择照片」的初始上传入口。根因：`onRemovePhoto` 只清了 `photoPreview`，没有删除 `replacePhotoId` 指向的原照片。

**修复**：`utils/photo-edit.js` 新增纯函数 `photoRemovePatch`，预览区「移除」与原图右上角 × 两个入口共用；换图预览中点「移除」= 丢弃新图 + 删除被替换的原照片，槽位清空并重置拍摄月份。

**同轮自审修复（同一页面/流程）**：

| 编号 | 问题 | 修复 |
|---|---|---|
| R1 | 加载完成前可先选图；加载结果清空 `replacePhotoId`，提交必报 `err.photo.replaceOnly`，补救时「移除」还会删原图 | 加载中/失败隐藏表单，只显示加载/重试；照片入口与提交按钮加门禁 |
| R2 | 加载失败后表单仍可提交：空 `keepPhotoIds`/空 `relations` 会清掉原照片与关系 | 失败态只显示错误 + 重试，提交拦截 |
| R3 | 「我的提交」下拉刷新误调 `getCat`，普通用户必然 `err.cat.notFound` | 改走 `loadMySubmissionForEdit` |
| R4 | `onUnload` 传 `false` 不清理未提交的已上传照片，云存储产生孤儿 | 未提交且不在提交中时清理；提交中/已提交不删 |
| R5 | 上传阶段只改状态值不同步文案，界面一直显示「正在压缩照片…」 | 改用 `setPhotoUploadStatus('uploading')` |
| R6 | `onRemovePhoto` 缺 busy 守卫，提交中仍可清槽位/删文件 | 补 `busy` 守卫 |
| R7 | 删除原照片后，下一张新图继承旧照片的拍摄月份 | 槽位清空时重置为本月 |
| R8 | 切语言后原照片的月份标签不刷新 | `refreshLang` 重算 `existingPhotos[].monthLabel` |
| R9 | 服务端 `canEdit=false`（编辑期间管理员已通过）仍可提交 | 禁用提交按钮并提示 `err.cat.notPendingEdit` |
| R10 | 换图提示未说明「移除」会删原图，容易误删 | 文案改为「保存后会用这张照片替换原照片；点「移除」会连原照片一起删除」 |

| 编号 | 结果 | 证据 |
|---|---|---|
| F72-1 | 复现序列：待审提交有原图 p1（2025-03）→ 点原图换图（preview+replacePhotoId=p1）→ 点「移除」→ 槽位 `showExisting=false / showPreview=false / canAdd=true / showMonth=true`，`existingPhotos=[]`、`photoPreview=''`、`replacePhotoId=''`、月份重置 2026-11；不再出现旧照片 | 模拟器实测 page data；`v2-13-photo-replace-preview.jpg`、`v2-13-photo-remove-empty.jpg` |
| F72-2 | 原图右上角 × 删除：删光后同样回到「+ 选择照片」，不会误删未提交的新图；历史 2 张照片删 1 张时保留另 1 张、不出现添加入口 | 页面 handler 测试 + 模拟器实测 |
| F72-3 | 页面 handler 回归：换图移除、× 删除、加载中禁止选图、加载失败/加载中/不可编辑时提交拦截、`onUnload` 按 busy/submitted 清理、上传文案、切语言月份、`retryLoadMySubmission` | `cloudfunctions/api/tests/client-submit-photo-remove.test.js` 13 条 |
| F72-4 | 纯函数状态转移：换图移除/无原图移除/× 删除/删正在替换的原图/不改入参 | `client-photo-edit.test.js` 新增 5 条 |
| F72-5 | 加载失败态：进入 `?id=不存在&from=my` 显示「猫咪不存在」+「重试」，表单与提交按钮不渲染 | 模拟器实测，`v2-13-my-submit-load-error.jpg` |
| F72-6 | 服务端契约无需改：`keepPhotoIds=[]`（无新图）→ `photos=[]、cover=null`、旧文件清理、`status=pending`；`keepPhotoIds=[]` + 新图 → 按新增落 1 张 | 只读审计用 fake-db 探针复核 |

**自动化**：云函数单测 **517/517**（v2.13.2 新增 18 条：页面 handler 13 + 纯函数 5）；i18n **543/543**；品种/标签一致；全部 JS `node --check` 通过。修复在模拟器用真实页面代码 + mock 选图/上传复测；未写真实云数据。

**部署/体验版**：本次为纯客户端改动，云函数不需要重新部署；已上传的体验版 1.0.6 不含此修复，需 owner 明确同意后重新上传并「选为体验版」。

**本轮审计发现但未修（服务端/后续排期）**：

1. **高**：删除云存储文件前未校验文件归属/是否仍被其它照片引用；任意登录用户可把公开接口拿到的他人 `fileId` 登记进自己的待审提交，再撤回/替换触发删除，造成他人照片不可逆丢失。建议上传路径带用户命名空间 + 删除前引用检查（需单独设计，避免破坏旧客户端）。
2. **中**：`updateMySubmission` 把 `keepPhotoIds` 当权威白名单，无 `photosVersion` 并发校验；多端/陈旧请求可能静默删掉另一端刚换的照片。
3. **中**：历史 pending 提交若有 2 张照片，服务端单槽位上限只拦「新增」不收敛存量；建议收敛到 1 张并补测试。
4. **中**：`listMySubmissions` / `listPending` 仍扫前 100 只已通过猫，数据量上来后照片提交会从「我的提交」消失（demo 数据 17 只不触发）。
5. **低**：`replaceMyPendingPhoto` 换图后不删旧云文件（该入口自 v2.7 起不可达）；整条撤回重试不幂等；`replaceMyPendingPhoto` 直接返回 DB 原始照片对象；`keepPhotoIds` 非数组时静默按「保留全部」处理。

## v2.13.3 服务端审计修复验收（2026-11-18）

针对 v2.13.2 服务端只读审计的 13 条发现逐项修复，全部补回归测试（`server-hardening.test.js` 17 条 + 客户端 1 条）。

| 编号 | 审计问题 | 修复 | 验证 |
|---|---|---|---|
| F73-1（F1，高） | 删除云文件前不校验归属/引用：任意用户可把公开 `fileId` 登记进自己提交，撤回/替换时删掉他人照片文件 | `lib/cloud-files.js` 删除前扫描 `cats.photos[].fileId`，仍被引用则跳过；扫描失败 fail-closed；软删猫引用不阻止清理 | 攻击场景：受害者猫仍引用文件 → `deletedFiles=[]`、受害记录不变；无引用/软删引用正常清理；db 故障不删 |
| F73-2（F2，中） | `keepPhotoIds` 无并发校验，多端/陈旧请求静默删另一端刚换的照片 | `getMySubmission` 下发 `photosVersion`；`updateMySubmission` CAS 比对 + `keepPhotoIds ⊆ 现有照片` 校验，冲突返回 `err.photo.stale`；旧客户端不传版本仍兼容 | 版本不符/未知 id → CONFLICT 且不写库；匹配/不传 → 成功 |
| F73-3（F10，低） | `keepPhotoIds` 非数组被静默当「保留全部」 | 类型校验 → `VALIDATION err.photo.invalidParams` | 字符串入参被拒 |
| F73-4（F3，中） | 历史 2 张待审照片可原样保留/替换后仍 2 张 | 重新提交时按「替换目标 → 原封面 → 第一张」收敛到 1 张并清理多余文件 | 2 张 → 1 张，`deletedFiles=[多余文件]` |
| F73-5（F12，低） | 待审照片被写成封面，`projectCat` 出现悬空 cover | 封面只指向已通过照片；审核通过时补封面 | 待审提交 cover=null；approve 后 cover=照片 |
| F73-6（F4，中） | `replaceMyPendingPhoto` 成功后不删旧云文件 | 成功后按引用校验清理旧文件 | `deletedFiles=[旧文件]` |
| F73-7（F6，低） | `replaceMyPendingPhoto` 返回 DB 原始照片对象 | 返回 `projectPhoto` 白名单字段 | 返回对象不含 `uploaderId` |
| F73-8（F7，低） | 照片已审核时替换误报 FORBIDDEN | 改为 `CONFLICT err.photo.alreadyReviewed` | 错误码/文案断言 |
| F73-9（F5，低） | 撤回提交重试报 NOT_FOUND，幂等分支不可达 | 不存在/已删返回幂等成功 | 连续两次删除均 `{deleted:true}` |
| F73-10（F13，低） | 撤回与并发编辑交错时按旧文档清文件，新文件成孤儿 | 两阶段删除：乐观锁置 `deleted:true` 并基于最新文档取文件 → 物理删除 + 清理 | 并发删除/approve 用例；重复删除幂等 |
| F73-11（F9，中） | 列表只扫前 100 只已通过猫，照片提交会消失 | `listPending`/`countPending`/`listMySubmissions` 改 `fetchAll` 分页取全量 | 105 只猫场景下待审照片仍出现在审核中心/我的提交 |
| F73-12（F11，低） | 提交失败时已上传的新图既不落库也不清理 | 客户端在服务端明确 `VALIDATION` 拒后删除候选云文件（预览保留，重试重传） | 页面 handler 测试：payload 失败后 `deleteFile` 被调用 |
| F73-13（缺失测试） | 文件清理/历史 2 张/陈旧 keep/删除幂等/替换清理/>100 列表无测试 | 新增 `server-hardening.test.js` 17 条 + 客户端 1 条 | 全部通过 |

**自动化**：云函数单测 **535/535**（v2.13.3 新增 18 条）；i18n **546/546**（新增 `err.photo.stale/invalidParams/alreadyReviewed`）；品种/标签一致；全部 JS `node --check` 通过。

**兼容性**：新增照片参数均为可选，旧体验版 1.0.6 不传 `photosVersion` 仍可提交；新错误码在旧客户端回退为通用 CONFLICT/VALIDATION 文案。

**部署/体验版**：云函数改动需要重新部署 `api`（在开发者工具人工确认）；本次未部署、未上传体验版。部署后旧体验版仍可正常使用。

**剩余未修/后续**：`F1` 审计建议的「上传路径带用户命名空间」未做（当前引用校验已阻断攻击，命名空间属纵深防御）；云存储孤儿清理任务仍未建（F11 只覆盖 VALIDATION 失败路径）；`listUsers`/`listComments` 100 条上限等既有上限问题见前文。

## v2.13.4 全项目复查修复验收（2026-11-18）

派 3 个只读 agent 复查云函数后端、小程序页面、客户端工具层/契约（未修改文件），对确认问题逐项修复；复查使用 `/tmp` 探针 + fake-db 驱动真实 handler 复现。

### 服务端

| 编号 | 复查问题 | 修复 | 验证 |
|---|---|---|---|
| F74-1 | `approve` 并发同名 TOCTOU：8/8 复现两条同名 approved | 写后复查同名并回滚本次通过，回滚失败也报冲突 | 5 轮并发最终 approved ≤1 |
| F74-2 | `updateCat` 整段写回，两个管理员并发改不同字段丢一个 | 只写本次 patch 字段；且只允许编辑已通过档案 | 并发改名字/简介两处都保留；pending → `err.cat.notEditable` |
| F74-3 | 注销账号只清 pending，rejected 提交与关系残留；仅取前 100 条 | `status in (pending,rejected)` + 分页取全量 + 清关系 | pending/rejected 软删、关系清空、approved 保留解绑 |
| F74-4 | `updateMySubmission` 关系写失败抛原始异常→客户端误标 VALIDATION 并删已落库文件 | 旧文件清理提前；关系失败抛 `INTERNAL`；客户端只对 VALIDATION 清候选 | 关系库故障时返回 INTERNAL、照片已落库、旧文件已清 |
| F74-5 | 照片提交删除重试不幂等；照片选择超限静默截断 | 已删/不存在返回 `count:0`；删除/审核超限报 `err.photo.tooManySelection`；单猫照片上限 100 | 重复删成功；101 张选择被拒 |
| F74-6 | `<uploadPhoto>` 返回 DB 原始对象；读侧布尔不归一 | `projectPhoto` 投影；`projectCat` 归一四个状态位 | 返回不含 batchId/uploaderId；字符串 true 归一 false |
| F74-7 | 审核中心 >100 个提交人丢昵称 | `fetchUsersByIds` 分页取全量 | 列表昵称不再截断 |

### 小程序

| 编号 | 复查问题 | 修复 | 验证 |
|---|---|---|---|
| F74-8 | 我的提交换图后下拉刷新：预览还在但 replacePhotoId 被清空 → 提交必报 replaceOnly | 刷新成功时重置预览/候选上传；加载加请求序号 | 页面测试：刷新后 `photoPreview=''`、无替换目标、快照正确 |
| F74-9 | 提交超时后退出/换图会删可能已落库的候选云文件 | `photoUncertain` 守卫：只有 VALIDATION 明确失败才删 | 网络失败后 onUnload `deletedFiles=[]` |
| F74-10 | `err.photo.stale` 只 toast，重试永远冲突 | 自动刷新 photosVersion/照片快照（保留表单、不删候选） | 页面测试：stale 后自动 getMySubmission、版本更新 |
| F74-11 | 管理员编辑档案无加载门禁，加载失败空表单可提交清空字段/关系 | 复用 loading/error + 隐藏表单 + 提交拦截 | 加载失败提交被拦，不发 updateCat |
| F74-12 | 关系弹层切校区旧请求覆盖新列表 | 请求序号守卫 | 旧响应后到不覆盖 `all` 列表 |
| F74-13 | 审核详情/审核中心/我的提交/用户管理/详情加载失败混成空态、无重试 | 补 loading/error + 重试；详情失败清旧数据 | 代码核对 + WXML handler 检查 |
| F74-14 | 删猫成功 toast 显示「删除档案」；预览下标错位；历史多照片月份继承错 | 新增 `detail.deleteSuccess`；预览按 URL 值定位；替换按目标照片月份预填 | i18n 551/551；页面测试 |

### 门禁

- `check-i18n` 新增 `msgKey`/`showStage`/`*Key` 字段/WXML `title-key` 扫描；新增运行时动态 i18n 冒烟、`ACTIONS` 契约测试、client cats/errors/breeds 单测。

**自动化**：云函数单测 **559/559**（v2.13.4 新增 24 条）；i18n **551/551**；品种/标签一致；全部 JS `node --check` 通过。模拟器未写真实云数据。

**部署/体验版**：本轮云函数改动需要在开发者工具人工确认后重新部署；前端改动需重新上传体验版才可见（均未执行，等 owner 确认）。

**剩余已知限制（记录）**：`fetchAll` 默认 50 页（5000 条）静默上限，数据量超限后列表/统计可能少算；`countPending` 每次 onShow 全量分页读（demo 17 只猫不触发，后续可加冗余计数）；云存储孤儿清理任务仍未建；`listCats/listFavorites/listUsers/listComments` 100 条上限沿用 PRD §10。

### F74 真实云验证（2026-11-18，云函数部署后）

**部署**：`api` 云函数 110 files / 208.6 KB，`status: success` / `detail: execution_success`（owner 在开发者工具确认）。

| 验证项 | 结果 |
|---|---|
| 基础 API | `ping` ok；`getConfig` → `{ownerClaimed:true, photoReviewRequired:true, aiEnabled:false}`；`countPending` → `{newCats:0,photos:0,total:0}`；详情页（橘座）渲染正常，console 无 error/warn |
| F2 照片版本 CAS | zqy01 创建临时待审提交（临时测试图）→ `getMySubmission` 返回 `photosVersion=0`；带 `photosVersion:999` 更新 → `CONFLICT err.photo.stale`；带 `0` 更新成功；再读 `photosVersion=1`、名字已更新 |
| F1 云文件引用校验 | 两只临时待审提交引用同一临时测试文件 → 删 B 后云存储 `test/f74-*.png` 仍在（A 仍引用）；删 A 后 `test/` `totalCount=0`（最后一个引用消失才删） |
| F5 删除幂等 | 同一临时提交连续两次 `deleteMySubmission` 均返回 `{deleted:true}`；删除后 `getMySubmission` → `NOT_FOUND` |
| 客户端真实加载 | zqy01 打开 `/pages/submit/index?id=<temp>&from=my`：`loading=false`、`loadError=''`、`existingPhotos=1`、`photosVersion=1`、`slot.showExisting=true` |
| updateCat 局部写 | owner 创建临时已通过档案 → 只改 name → intro 保持原值；`deleteCat` 后 `getCat` → `NOT_FOUND` |
| 清理 | `listCats` 无「验证F74」残留、待审 0、云存储 `test/` 为空；演示猫「橘座」照片文件 info 200 完好；owner 会话已恢复（乐乐饲养员/owner） |

## 点赞数据治理与第二轮复查验收（v2.13.5 / v2.13.6，2026-11-18）

### 点赞清理（线上真实云）

**根因**：种子猫预置虚假 `likeTotal`（12/7/21…）且无 `cat_likes` 明细；历史测试点赞指向已删除用户/猫，导致所有真实用户取消赞后仍有赞。

| 步骤 | 结果 |
|---|---|
| 清理前 | 猫 `likeTotal` 合计 **127**（种子伪造 + 真实 rows）；`cat_likes` 16 行，owner 真实点赞 25 次 |
| 部署 `reconcileLikes` 后执行 | `catsAdjusted:11`、`beforeTotal:127` → `afterTotal:25`；`removedStaleUserLikes:0`、`removedOrphanCatLikes:0`（无缺失用户行，主要清种子伪造） |
| 第二次执行（幂等） | `catsAdjusted:0`、`beforeTotal=afterTotal=25` |
| 清理后 | 橘座/西特乐/大白/团子等 → 0；花花 5、小八嘎 7、奶油 8、token 3、站站 1、年糕 1（均为 owner 真实点赞，按要求保留）；`cat likeTotal = cat_likes.count 之和` |
| 端到端 | 临时已通过猫 like×2 → total 2 → unlike×2 → total 0；删除临时猫后 `getCat` NOT_FOUND，无残留 |
| 种子数据 | `lib/seed-data.js` 种子猫 `likeTotal` 全部改为 0，避免下次 seed 重新写入虚假总数 |

### 第二轮只读 agent 复查（3 个）修复

| 编号 | 问题 | 修复 |
|---|---|---|
| F75-1 | `reconcileLikes` 快照窗口内新用户/新猫的真实点赞被误删；绝对值写回覆盖窗口内 like/unlike | 删除前二次确认用户/猫仍缺失；读失败保留并计入；likeTotal 改原子 `inc` 增量；新增 >100/并发/幂等/未知读回归 |
| F75-2 | `deleteAccount` 绝对值回补覆盖并发点赞；清理失败仍扣计数；>100 点赞漏回补；不撤回本人 pending/rejected 照片 | 改为按实际剩余明细原子 `inc` 回补；失败不扣；分页取全量；撤回他人猫上本人未通过照片并清文件/回退封面 |
| F75-3 | like/unlike、favorite/unfavorite 两笔写非原子，第二笔失败永久 skew | 第二笔失败回滚明细；新增 `reconcileFavorites`、`cleanupDeletedCatComments` |
| F75-4 | `deleteCat` 清了明细但 `likeTotal/favoriteTotal` 不归零；评论批量软删可能超单次 update 上限 | 软删同时归零；批量评论改 `updateWhere` 循环 |
| F75-5 | `updateCat` 并发改名 TOCTOU 产生两条同名 approved | 写后复查/回滚，approved 同校区同名 ≤1 |
| F75-6 | `submitCat` 关系半失败回滚猫后遗留孤儿关系行 | 回滚前 `removeRelationsForCat` |
| F75-7 | `listComments` 不校验猫存在/未删；`fetchAll` 无固定排序 | 增加猫校验；`fetchAll` 固定 `orderBy('_id','asc')` |
| F75-8 | 首页静默登录非 UNAUTHORIZED 失败也会走微信 login → 静默换号/丢身份 | 只有 UNAUTHORIZED 才清 token 登录；新增 `client-index-login` 回归 |
| F75-9 | 首页加载失败空白无重试；首页/收藏/详情刷新与点赞/收藏并发时旧快照覆盖新计数 | 首页 loading/error+重试+空态重算；在途刷新作废/重拉；收藏按钮连点守卫 |
| F75-10 | 详情评论系统昵称切语言不刷新；审核详情上传者昵称未 `displayNickname`、全角冒号硬编码 | 保留 rawNickname 动态翻译；上传者昵称 `displayNickname` + `audit.uploaderLine` i18n |
| F75-11 | 详情/审核预览个别 URL 失败时点 A 看 B；my-photos 错误无重试；编辑页下拉刷新静默丢未保存修改 | 定位失败不回退；补重试；有未保存修改先弹确认 |

**自动化**：云函数单测 **574/574**（新增 12 条）；i18n **554/554**；标签/品种一致；全部 JS `node --check` 通过。真实云清理只操作临时猫/临时照片并已清理（`test/` 云存储目录为空）；演示猫照片未受影响；owner 会话已恢复。

### 最终线上清理（2026-11-18，v2.13.6 部署后）

- 部署：`api` 112 files / 219.2 KB，`execution_success`（owner 确认）。
- `reconcileLikes` 第一轮：`removedOrphanCatLikes:4`（删猫/软删猫残留行）、`removedZeroCountLikes:7`（like→unlike 后的无效行）、`catsAdjusted:0`、`beforeTotal=afterTotal=25`；第二轮：`likesScanned:6`、删除 0、调整 0（幂等）。
- `reconcileFavorites`：12 行、`removedStaleUserFavorites:0`、`removedOrphanCatFavorites:0`、`beforeTotal=afterTotal=12`；第二轮无变化。
- `cleanupDeletedCatComments`：30 只历史软删猫、13 条评论软删。
- 最终 invariant：`cat_likes` 仅剩 **6 行**（全部为 owner 真实点赞：5+7+1+8+3+1=25），所有猫 `likeTotal` = 明细之和；无点赞猫全部为 0；`花花` 详情 `likeTotal=5, myLikeCount=5`（owner 真实点赞保留）。
- 收尾：`test/` 云存储目录 `totalCount=0`；无「验证F」临时猫残留；待审 0；owner 会话正常（乐乐饲养员/owner）；演示猫照片未受影响。
- **体验版 1.0.7 已上传**（owner 确认，代码包 390,788 bytes；上传任务 `confirmation_upload_1f0f28d8-...` → success），待 owner 在公众平台「版本管理 → 开发版本」选为体验版。云函数已先行部署（112 files / 219.2 KB）。

## v2.13.7 体验版照片全部加载失败修复（云存储权限，2026-11-18）

**现象**：体验版 1.0.7 由组员手机扫码后，所有猫咪照片（首页封面 / 详情 / 照片墙）和头像都显示灰色占位猫；owner 自己微信（含同一手机上未绑微信的测试账号）能显示照片但偶发慢。组员 vConsole 无红色报错。

**根因**：云开发控制台 → 存储 → 权限设置当时为 **「仅创建者可读写」**。云存储 `cats/` 101 个照片、`avatars/` 4 个头像的 COS `Owner.ID` 全部是 owner 微信（`1533927872`，云存储写入走客户端 `wx.cloud.uploadFile`），所以只有 owner 本人能通过 `wx.cloud.getTempFileURL` 换取 URL；其他微信用户按文件失败（`status !== 0`，不抛 JS 异常），客户端 `utils/cats.js#resolveTempUrls` 对失败项静默回退 `/images/cat-placeholder.png`，于是「所有猫都是灰占位图、控制台无报错」。

**证据**：
- 权限设置项：owner 在控制台确认为「仅创建者可读写」。
- 修改前：无签名、无身份信息的 CDN 裸 URL `GET https://636c-cloud1-...tcb.qcloud.la/cats/...jpg` → **HTTP 403**。
- 存储 `list`：`cats/` 101 个文件、`avatars/` 4 个文件，Owner 全部为 `1533927872`（不存在「组员自己上传的文件」）。
- 修改后：同一批裸 URL（抽查 6 个 cats/avatars 文件）→ **HTTP 200**、`content-type: image/jpeg`。

**修复**：云开发控制台 → 存储 → 权限设置改为 **「所有用户可读，仅创建者可写」**（与「客户端只读展示、写操作走云函数；用户 `wx.cloud.uploadFile` 上传自有文件」的既有设计一致）。**即时生效，无需重新上传体验版**；组员退出重进或下拉刷新即可看到照片。

**模拟器复验（真实云、owner 身份）**：
- 冷启动（清 storage 后 `reLaunch`）首页 16 只猫、14 个封面 URL 全部解析成功，截图照片正常（`aclfix-index.jpg`）。
- 详情页封面 + 关系封面正常（`aclfix-detail.jpg`）；照片墙 `loading:false`、`loadError:''`、3 个月份分组 18 张照片全部有 URL（`aclfix-gallery.jpg`）。
- `我的` 页头像正常渲染（`aclfix-me.jpg`；事故截图里为灰色空圈）。
- 客户端 `wx.cloud.getTempFileURL` 返回 `status:0`。
- 跨账号（组员微信）复验：组员完全退出小程序重新扫码 + 下拉刷新后，照片全部正常加载（owner 2026-11-18 17:2x 确认），事故闭环。

**防回归**：已写入 `AGENTS.md`「环境与坑」与 `docs/demo/env-notes.md`。客户端对 `getTempFileURL` 失败项目前是静默回退，放大了排查难度；后续（演示后）可加失败日志/重试提示，本次为降低演示前风险不改客户端代码。

## 独立审查与修复（2026-11-17 晚，v2 合入后）

两个只读 reviewer（后端/小程序端）审查 v2 diff，发现并已修复：

| 编号 | 问题 | 修复 |
|---|---|---|
| H1 | 注销账号不清理 `cat_favorites`，收藏数永久虚高；待审投稿撤回不清理关系 | 注销时删除收藏行并按猫扣回 `favoriteTotal`（负数兜底）；待审投稿清关系；补测试 |
| H2/M1 | 关系只存单向规范类型：对方保存表单会把「未知性别的爸爸」改写成妈妈；性别变化只修一侧 | 关系文档增加 `inverseType`（双向角色），读取按视角取；未变关系保留原值；改性别只规范化当前猫自己的角色；补 6 条回归测试 |
| M2 | 提交猫后关系写失败会留下半成品，重试产生重复待审 | 关系写失败回滚刚建的猫；关系先写再写猫字段 |
| M3 | 并发/连点取消收藏会多扣 1 | 只有 `removeWhere` 真的删掉记录才扣；补并发测试 |
| M4 | 删猫不清收藏行 | 删猫时 best-effort 清 `cat_favorites` |
| M1(client) | 关系卡无封面用人像占位 | 统一用猫占位图 |
| M2(client) | 用户角色 chip 高亮停在「全部」 | `buildRoleTabs(role)` 显式传新角色 |
| M3(client) | 审核详情看不到品种/失踪/关系 | 审核页新增 breed/isMissing/关系摘要 |
| L1–L7 | 看板领养并入绝育卡、收藏页无错误重试、英文单复数、筛选 safe-area、死 import、非法 breed 回填等 | 已修（错误文案切语言刷新留作已知限制） |

**测试**：350/350；i18n 434/434；品种一致性 OK；全部 JS 语法 OK。云函数已重新部署并真实调用验证。（v2.1 增补后：362/362、i18n 436/436，见上节。）

## 待 owner 处理/确认

1. **集合权限**：`cat_favorites` / `cat_relations` 由 CLI 创建，默认权限偏松；请在「云开发控制台 → 数据库 → 集合权限」把这两个集合设为「所有用户不可读写」（与其余 5 个一致）。已实测客户端可直接读这两个集合，必须手动收紧。
2. **品种分布**：线上 24 只猫都还没填品种，所以该模块为空；在「编辑档案 → 品种」给猫补品种后即可显示（种子猫可跑 `seed` 重建，但会重置种子猫的评论/点赞）。
3. **真机**：以上均为模拟器 + 真实云函数；真机需用体验版（本次按要求**未上传**）。
4. **云函数超时**：`api` 云函数仍是默认 3s。v2.5 优化后正常请求 0.5–1.3s，但冷启动/批量审核时建议在「云开发控制台 → 云函数 → api → 配置」把超时改到 20s（命令行无此能力）。
