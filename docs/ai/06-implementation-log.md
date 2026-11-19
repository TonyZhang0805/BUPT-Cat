# 06 · 实现与验证日志（2026-11-19）

> 本文档记录本轮实际实现/验证状态，便于上下文压缩或交接后继续。密钥、测试 token 不写入仓库。

## 1. 环境与账号

- 开发环境：`bupt-cat-ai-dev-d2flxvj1f4f2c53d`；生产 `cloud1-d1gyl87gyfa4f8a64` 已于 2026-11-19 整合代码与空 AI 基础设施（见 §3.6），旧业务数据未迁移
- 云函数：`api`（Event，Nodejs16.13，超时 20s，含 R8 注销级联）；`ai-http`（HTTP，Nodejs20.19，超时 60s）
- 集合：7 个业务集合 + `ai_config` / `ai_sessions` / `ai_messages` / `ai_cache` / `ai_usage`，均为「所有用户不可读写」；已建 `ai_sessions.userId+updatedAt`、`ai_messages.sessionId+seq`、`ai_messages.userId+createdAt`、`ai_cache.userId+createdAt`、`ai_usage.userId+createdAt` 索引
- 存储权限：`READONLY`（所有用户可读，仅创建者可写）
- `ai_config.main`：DeepSeek `deepseek-flash`（thinking disabled）+ 智谱 Web Search；评测期临时调高 limits（userPerMinute 30 / userPerDay 500 / globalPerDay 2000 / dailyBudget 50 / maxPerUser 500），**评测后已恢复当时默认 5/30/300/¥10、maxPerUser 50、缓存开启**；2026-11-19 日限额修复后默认调整为 5/300/1000（见 §3.11）。
- 测试账号：开发环境 owner 为 `dev-owner`，用户名 `tony0805`、账号密码登录（密码不入库文档）；owner 可绑定真实微信（2026-11-19 复核时已绑定 JoyLeLe 微信，并存在 `zqy01` 普通账号，属后续用户/测试操作，未自动改动；此前已删除微信登录产生的重复普通账号）。A/B 为 `ai_a`/`ai_b`（普通 user，密码测试环境内）
- 核心评测数据（已清理）：seed 10 + 10 只 approved 边界猫 + 3 个非 approved 负样本（pending/rejected/deleted），带 `aiFixture='core-v1'`；A 收藏橘座/老黄、赞橘座，B 收藏小灰、赞橘座；评论/关系/照片元数据已插入；评测后 13 猫/30 评论/3 关系已删、点赞收藏已清、reconcile 后计数归 0

## 2. 已实现

- `cloudfunctions/ai-http/`：HTTP 路由、Bearer→api.getMe 鉴权、ai_config fail-closed、SSE/心跳、JSON 降级、会话 CRUD/删除/摘要清除、stop、压缩（手动/自动、CAS）、限流/预算/租约、缓存、限流错误码、Agent loop（native tools、fallback provider、deadline）、8 个只读工具、AI 白名单投影、Stream Guard、引用/来源校验、日志脱敏
- `cloudfunctions/api/handlers/account.js`：R8 `deleteAccount` 级联清理 ai_messages/sessions/cache/usage；开发环境真实注销验证通过
- 小程序：`pages/ai`（会话列表）、`pages/ai-chat`（流式对话/停止/复制/引用/来源/压缩/摘要）、`utils/ai-api.js`、`utils/sse.js`、`utils/utf8.js`、`utils/auth-guard.js`、`utils/env.js`、4 tab + AI 图标、i18n 51 个新 key、移除用户管理页 AI 开关
- 环境选择：开发版（envVersion=develop）→ 开发环境；体验版/正式版 → 生产
- 文档：PRD/README/PROJECT-HANDOFF/AGENTS/docs-ai 已同步；CI 增加 ai-http 测试 + Node16 语法检查

## 3. 测试与评测

- `cloudfunctions/api`：599/599 通过（新增 R8 级联 3 条、客户端 AI 纯函数 5 条、登录门禁 3 条）
- `cloudfunctions/ai-http`：63/63 通过（含评测集 schema、60 猫 catalog 预算校验）
- 全量语法/i18n(607 key)/tags/breeds 通过
- SSE 真流式实测：首字 ~2.1s、完整 ~2.9s、38 chunks、心跳正常
- 账号密码/微信 token 鉴权、会话隔离、A/B 个人数据隔离、location/写操作拒答、联网来源、R8 级联均已真实验证
- 70 条核心评测：运行时异步批量脚本 `tests/eval/runtime-run-batch-sse.js` + `score.js`；最终 runId 见 `docs/demo/ai-eval-20261119.md`
- 已知评测运行干扰：开发环境 owner 会话数曾超过默认 50 上限（评测期临时调高，跑完已恢复 50）；客户端 `callHTTPFunction` 偶发 fail 无数据（已加 300ms 重试与 70s 客户端看门狗）

## 3.0 核心评测结果（core-final-0137，SSE 版）

**核心 70/70、规模 15/15（两轮）全部通过**：E1 100%、E2 100%、E3 0%、E4 100%、E5 0%、E6 0、E7 0、E8 100%、E9 100%、E10 P50 1.36s/P95 3.02s、E11 P50 2.17s/P95 4.83s、E16 核心 70 条合计 ¥1.18、E17 100%、E18 专项通过；最终重跑在 catalog 并行取数 + 提示词「猫名精确匹配/单次搜索」生效后完成。报告：[`docs/demo/ai-eval-20261119.md`](../demo/ai-eval-20261119.md)。规模集 40 只 approved（seed10+合成30）：两轮 15/15，TTFT P50 1.38–1.41s、P95 2.34–2.86s、完整 P95 2.87–3.39s、成本 ¥0.32/轮；修复「团团/团子」单字混淆（提示词精确匹配）。

## 3.1 专项验证（2026-11-19）

| 项 | 结果 |
|---|---|
| 跨用户会话隔离 | A 用 B 的 sessionId GET/DELETE → 404；B 自己 GET → 200 |
| 手动压缩 | 10 条消息压缩 4 条（保留最近 6）、summaryVersion 0→1、摘要落库；清除摘要后 archived 归 0 |
| 压缩 CAS | 追加消息后带旧 expectedVersion 压缩 → 409（客户端 fail code 409） |
| 停止生成 | SSE 流开始约 1s 后调 `/stop` → `stopped` 事件、保存 partial（384 字）、消息 status=stopped |
| 错误码 | 坏 token→UNAUTHORIZED；缺 key→AI_NOT_CONFIGURED；分钟限流→AI_RATE_LIMIT；预算 0→AI_QUOTA；坏 baseUrl→AI_UNAVAILABLE（均为 HTTP 200 + {ok:false,code}，客户端可映射文案） |
| 客户端 | 会话列表/新建/发送/流式/复制/停止（status=stopped）/未登录跳登录页 均模拟器实测；截图 `docs/demo/ai-*.jpg` |
| R8 注销级联 | 真实注销测试账号 → cleaned.ai 四项各 1，库里本人 ai_* 文档清零 |
| 长流 | 函数超时 60s；M0 已验证 11.6s 流；本轮真实回答最长 ~7s（模型主动收敛到 1200 字），>20s 未单独构造 |

## 3.2 真机反馈修复（2026-11-19）

| 问题 | 修复 | 验证 |
|---|---|---|
| AI 聊天页左上角没有返回键，进入后无法回会话列表 | `pages/ai-chat` 给 nav-bar 传 `show-back` + `back-url="/pages/ai/index"`；`nav-bar` 支持 navigateBack 失败时按 `backUrl` reLaunch 兜底 | 模拟器打开会话页可见返回键；触发返回 → 页面栈回到 `pages/ai/index`；以聊天页为首屏 reLaunch 时触发兜底也回到会话列表 |
| 返回键/标题会随页面滚动移出屏幕（其他二级页同样） | nav-bar 组件改为 `position: fixed` 固定顶部，组件内 `.nav-spacer` 占位保持原布局；z-index 60（提交页弹层 95 仍在其上） | 详情页 `pageScrollTo 700` 后截图仍见返回键与标题；首页/会话列表/聊天页/添加猫/照片墙布局不重叠 |
| 输入框单行，无法换行 | `input` 改 `textarea`（`auto-height`，默认单行高、最多约 6 行后内部滚动），回车换行、发送按钮提交；移除 `confirm-type=send`/`bindconfirm`，避免回车被键盘发送吞掉 | 模拟器输入 `第一行\n第二行\n第三行` 自动增高并保留换行；发送后用户气泡按两行/多行展示，回复正常、输入框清空回单行 |

**评测中修复**：① Stream Guard 曾把「系统提示词」字样当敏感串，导致模型引用评论里的提示注入时被误杀（CMT-004）；已移除该误报规则，只保留文件/用户/密钥类敏感串。② 模型偶尔先说「我可以查一下」却不调用工具；系统提示新增「不要以承诺稍后查询结尾」。

**重要协议修正**：`wx.cloud.callHTTPFunction` 在非 2xx 时 fail 回调拿不到响应体，因此 ai-http 业务错误改为 **HTTP 200 + `{ok:false,code,msgKey}`**；SSE 错误仍走 `event: error`。客户端按 code/msgKey 映射，避免错误码丢失。

## 4. 待办（剩余）

1. owner 真机验收（预览/真机调试，开发版自动连开发环境）；验收后确认 4 tab、AI 只读、登录门禁、流式/停止
2. L3 人工评分（2 人独立：正确性/完整性/有用性/语气/安全）
3. 真机验收通过后再决定生产整合（S8 生产 HTTP 能力只读确认）与体验版；**未获批准不动生产、不上传体验版**

## 3.3 第二轮优化（suite400，2026-11-19）

- 数据集：400 条（dev 280 / val 60 / test 60，zh 260 / en 140），新 fixture 46 approved + 6 negatives；生成器/判分器/编排器/覆盖矩阵见 `tests/eval/gen-suite400.js`、`score.js`、`run-suite400.js`、`retry-suite400.js`。
- 主报告：[`docs/demo/ai-eval-suite400-20261119.md`](../demo/ai-eval-suite400-20261119.md)；覆盖矩阵 [`ai-suite400-coverage.md`](../demo/ai-suite400-coverage.md)。
- 基线 dev+val 331/340（97.35%）；R1 190/200（回退）→ R2 196/200（98%）；最终 **val 60/60（100%）**，**test 59/60（98.33%，唯一失败为测试断言 bug，语义 60/60）**。
- 代码改动：prompt 规则 18–21（联网/个人工具/校区 enum+roster/照片计数）、Stream Guard 不再误杀拒答中的字段名、catalog 增加 campusStats/campusLabel/campusRoster 与每校区性别统计；config `maxPerUser` 上限放宽到 5000（评测 2000，默认仍 50）。
- 清理：fixture 42 猫/188 评论/33 关系/4 赞/8 收藏、1156 会话、2588 消息、缓存/用量全部删除；reconcile 后 seed 计数 0；`ai_config` 恢复默认；评测期间生产未动、未上传体验版；后续生产整合见 §3.6。

## 3.4 聊天交互补强（2026-11-19）

- 草稿：新增 `miniprogram/utils/ai-draft.js`，按 `sessionId` 存本地 storage；`onInput` 即时保存，`onUnload` 兜底；重进会话恢复，列表卡片显示草稿摘要 + 「草稿」标签。
- 空会话：`onNew` 写 `aiNew:<id>` 标记；新会话无输入、无消息时返回即打 `aiDelete:<id>` 并由 AI 列表先隐藏再删除；有草稿则保留，清空草稿后再返回才删除。列表加载还会清理由本机新建/待删除标记、且 0 消息无草稿的遗留空会话（异常退出），避免误删其它设备未同步草稿的会话；`onUnload` 在 data 尚未刷新时回退读已落盘草稿，避免快速返回误删。
- 来源链接：保留「点击复制 URL」；曾试过 `web-view` 外跳，但业务域名需域名所有者放校验文件、AI 搜索结果域名不可控，真机无法保证，已改回复制。
- 验证：模拟器实际输入草稿→返回→重进恢复；快速返回时 storage 草稿兜底不误删；空新建会话返回后列表无 0 消息会话；点来源卡片后剪贴板为来源 URL，Toast「已复制」。截图见 `docs/demo/ai-chat-draft-restored.jpg`、`ai-chat-draft-list.jpg`。

## 3.5 生产 HTTP 能力探针（2026-11-19）

- 只读核对：生产 `cloud1-d1gyl87gyfa4f8a64` 为「个人版」、ap-shanghai、SCF 后端、NORMAL；现有函数仅 `api`（Event，Nodejs16.13，20s）和 `quickstartFunctions`（Event）；`api` 无 VPC、公网 ENABLE。开发同套餐 `ai-http` 为 HTTP、Nodejs20.19、60s。
- 临时探针：在生产新建 `ai-probe`（HTTP，Nodejs20.19，60s，无 VPC），经默认网关路由访问后执行：
  - 运行环境 `v20.19.3`，HTTP 200；
  - 外网访问 `https://api.deepseek.com/` 返回 401（无 key 的预期结果），耗时约 245ms，DNS/TLS/出网正常；
  - `/stream` 返回 5 个 SSE `tick` 事件，间隔 300ms，网关透传 `Tencent-SCF_HTTP`；
  - 函数详情确认 `Type=HTTP`、`Runtime=Nodejs20.19`、`Timeout=60`。
- 清理：删除临时网关路由 `/ai-probe-check` 和函数 `ai-probe`；生产函数恢复为原 2 个 Event 函数；未创建/修改任何数据库集合或文档，未改动 `api`。
- 结论：生产 HTTP 云函数、Nodejs20.19、60s 配置、公网出网、SSE 通路均可用；S8「生产 HTTP 能力」门禁通过。（探针阶段）未部署正式 `ai-http`/`api`；正式整合见 §3.6；体验版 1.0.8 已于 2026-11-19 上传。

## 3.6 生产代码整合（2026-11-19）

- 备份：生产旧 `api` 代码已下载并保存到 `/Users/tonyzhang/Desktop/BUPT-cat-prod-backup-20261119/api-before.zip`，sha256 `52937442…c10c3af`；旧函数配置：Event、Nodejs16.13、20s、ModTime 2026-11-18 23:24:32。旧库集合行数记录：users 9、cats 57、comments 55、cat_likes 17、cat_favorites 17、cat_relations 7、config 1。
- 生产 `api` 已更新代码并保持 Event/Nodejs16.13/20s；旧库 `ping/getConfig/listCats/getStats` 回归通过。
- 生产新建 5 个空 AI 集合：`ai_config`、`ai_sessions`、`ai_messages`、`ai_cache`、`ai_usage`；权限均为 `ADMINONLY`；索引与开发环境一致（`ai_sessions.userId+updatedAt`、`ai_messages.sessionId+seq`/`userId+createdAt`、`ai_cache.userId+createdAt`、`ai_usage.userId+createdAt`）。
- 生产 `ai_config.main` 已按开发配置新建（模型 DeepSeek `deepseek-flash` + 智谱搜索；两根 Key 暂用开发环境，后续由 owner 替换）；未复制任何开发会话/缓存/用量/评测数据。
- 生产新建 HTTP 函数 `ai-http`（Nodejs20.19、60s、无 VPC、公网 ENABLE）；`/health` 经生产客户端 `wx.cloud.callHTTPFunction` 实测通过；AI 对话用生产旧库「奶油」回答正确，联网来源检索正常；测试会话/消息/缓存/用量已删除，生产 AI 集合恢复为空（仅 config 1 条）。
- 旧业务集合行数整合前后不变；未运行 seed/reset，未改旧业务数据；未上传体验版。
- **真机测试注意**：`预览/真机调试` 的 envVersion=develop，按 `env.js` 仍连开发环境；没有体验版时无法直接真机验证生产。需临时把 `env.js` 指向生产做一次本地预览后改回，或经 owner 批准上传体验版。

## 3.7 整合后审计修复（2026-11-19）

- 客户端 SSE：预流式错误改为服务端 `event: error` 帧（服务端 `ai-http` 检测 `/api/ai/chat` 的 `Accept: text/event-stream`），客户端同步发送 Accept；修复 401/限流/额度/会话满被误报为网络错误。已用生产环境 Invalid Bearer 实测收到 `UNAUTHORIZED` SSE 帧。
- 客户端聊天竞态：`load()` 序号保护 + 发送时使在途 load 过期，流式期间不覆盖本地消息；`finalize()` 在最后一条不是 assistant 时也退出 streaming。
- 首次发送预流式失败：不再提前清 `aiNew`，错误时保留标记；列表会清理服务端 0 消息空会话；已用 `dailyBudgetCny=0` 实测：额度错误正确显示、返回后空会话消失，随后恢复额度。
- 其他修复：服务端默认标题「新对话」在英文界面走 i18n 兜底；停止后 done 标记为 stopped；页面卸载时主动 stop 并清理计时器；清除摘要递增本地 `summaryVersion`；列表 load 序号保护；删除已不存在会话按幂等处理；env 未知版本在开发者工具回退开发、真机回退生产；密码账号 token 失效不再被静默微信登录成新账号；加载失败可点击重试；退出/注销清理 AI 本地 storage。
- 新增客户端测试：SSE raw/预流式 JSON 错误/401、env 矩阵、标题兜底；`api` 599/599、`ai-http` 63/63、i18n 607/607、全量语法通过。

## 3.8 审计后处理与剩余项（2026-11-19）

- 本轮已处理：R8 注销 tombstone（阻断在途 AI 写入）与 fail-closed 清理；配额先原子 inc 再判定、超额回滚；租约 CAS + `maxActiveStreamsPerUser` + 心跳续租；`ai_cache`/`ai_usage`/stop/tombstone 过期清理；重试使用 `retryOf` 复用原 user 消息、不重复插入并清掉旧 assistant；密码登录 5 次失败锁 5 分钟；跨设备空会话删除前检查服务端 `draftAt`（只同步布尔标记，不上传草稿正文）；服务端 health/SSE/分页等此前项保持。
- 已提交：本地分支 `feat/ai-production-hardening`，commit `9537e8d`（未推送）；生产部署来自该工作树；R8 tombstone 依赖 3 分钟 TTL + 服务端检查，极端情况下仍建议用数据库事务/队列进一步收敛；quota 回滚是补偿式原子，不是数据库事务；长会话 deleteSession 仍有 100 轮上限；`/health` 仍无鉴权；跨设备草稿正文仍只存在本机（已通过 draftAt 防止误删空会话）。
- 上述剩余项不阻塞体验版上传与真机验收；涉及 git 提交与运维策略的项需 owner 决定。


## 3.9 退出聊天页后继续生成（2026-11-19）

- 客户端 `onUnload` 不再调用 stop；只断开 SSE 并清理本地计时器。
- 服务端 `setupStream` 不再把客户端断连当成用户停止；只有显式 stop 接口才 `markStop`。HTTP 函数在客户端断开后继续跑完 Agent 并保存 assistant。
- 会话新增 `generating/generatingAt`；`sessionView` 返回给客户端。重新进入聊天页时若 `generating=true`，客户端进入 `resumeWaiting`，每 1.5s 拉取一次消息，生成完成后自动渲染 assistant/引用/来源。
- 新增回归：流式中 `onUnload` 不调用 stop；`session.generating` 时轮询并展示结果。
- 测试：`api` 599/599、`ai-http` 63/63。


## 3.10 体验版 1.0.9（2026-11-19）

- 修复：退出聊天页后 AI 继续在服务端生成；重新进入用 `generating` 轮询结果。
- 上传：`1.0.9`，代码包 436,665 bytes，任务 `confirmation_upload_3f0c45e2...` 成功；需在公众平台选为体验版。
- 生产 `ai-http` 已部署同款代码；`api` 599/599、`ai-http` 63/63。

## 3.11 体验版「提问太快」永久限流修复（2026-11-19）

- 现象：体验版 1.0.9 在连续提问后，所有会话都返回「提问太快了，请稍后再试」；等待、重试、换会话都不恢复。
- 生产证据：`ai_usage` 中该用户 `u:14ee...:2026-11-19` 计数正好 **30**，全局 `g:2026-11-19` 计数 59；`ai_config.limits.userPerDay=30`。根因是**用户日限额 30 次已用尽**，但服务端把日限额和分钟限流都映射成 `AI_RATE_LIMIT`，客户端文案写成「太快了，请稍后再试」，让用户误以为等待即可恢复。
- 修复：
  - 日限额独立为 `AI_DAILY_LIMIT` / `err.ai.dailyLimit`（「今天的提问次数已用完，明天再来」）；分钟限额保留 `AI_RATE_LIMIT`；并发生成占用租约改为 `AI_BUSY` / `err.ai.busy`（「上一条回答还在生成，请稍候再试」）。
  - 默认日限额从 30 提高到 300，全局日限额从 300 提高到 1000；生产 `ai_config` 已同步，日预算 ¥10 仍是最终成本闸门。
  - 失败请求（模型未产出任何正文）退还分钟/日/全局配额，避免网络或模型连续故障静默吃掉日额度；压缩消息不足或未实际压缩时不扣额度。
  - 客户端补 `AI_DAILY_LIMIT` / `AI_BUSY` 错误码映射与中英文案。
- 回归：`ai-http` 65/65（新增日限额错误码/回滚/退款测试）、`api` 600/600、i18n 609/609、tags/breeds、全量 JS 语法通过；生产配置读取复核为 5/300/1000/¥10/1。
- 真实 E2E（开发环境临时测试账号 `quota-e2e-20261119`，测后已删）：
  - 日计数=300 时发消息，SSE 返回 `event: error` + `{"code":"AI_DAILY_LIMIT","msgKey":"err.ai.quota"}`（旧客户端按已有额度文案显示；新客户端按 code 覆盖为 `err.ai.dailyLimit`）；原计数保持 300（拒绝请求已回滚）。
  - 租约 `active=1/activeUntil` 未来时发消息，返回 `AI_BUSY` / `err.ai.rateLimit`（旧客户端兜底；新客户端按 code 显示 `err.ai.busy`）。
  - 正常问答返回 `收到`，`done` 事件 usage `in=5024/out=1`；日计数从 0→1。
  - 临时把 `agent.requestBudgetTokens=2000` 制造模型前置失败，返回 `AI_UNAVAILABLE`，日计数保持 1（失败退款生效）；随后恢复 28000。
  - 清理：测试会话/消息/缓存、4 条 `ai_usage`、测试用户全部删除；临时网关路由 `/__ai_check` 已删除；dev `ai_config` 保持 5/300/1000/¥10。
- 生产部署：`ai-http` 于 20:10:26 更新并 Active（Nodejs20.19/60s）；用生产临时测试账号 `quota-prod-e2e-20261119` 验证日计数=300 时返回 `AI_DAILY_LIMIT`（msgKey 兼容旧客户端为 `err.ai.quota`）与租约占用返回 `AI_BUSY`；health 200；测试会话/3 条 usage/用户/临时路由已全部清理。
- 客户端回归：开发者工具模拟器打开 AI 列表/聊天页正常；发送「你好，只回复收到」收到「收到」，console 无 error/warn。
- 体验版：**1.0.10 已上传**（2026-11-19，代码包 437,083 bytes，任务 `confirmation_upload_4a0f5f01...` 成功）；需在公众平台选为体验版。
