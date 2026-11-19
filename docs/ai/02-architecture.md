# 02 · 架构设计（草案）

> 状态：待 owner 审阅｜版本：v0.5｜日期：2026-11-18（修订：M0 HTTP 云函数可行性实测结果——控制台创建、SSE 可用、Node20.19、超时 20s、无 abort、header 身份；详见 05 报告）
> 关联：[需求](01-requirements.md) / [评测](03-evaluation.md) / [开发计划](04-development-plan.md)
> 本文档只描述设计，不含代码改动；未开始开发。

## 1. 现状与约束

| 项 | 现状 |
|---|---|
| AppID | `wxb673807e038d01e3` |
| 生产云环境 | `cloud1-d1gyl87gyfa4f8a64`（`miniprogram/app.js` 写死） |
| 云函数 | 仓库里只有一个 `api`（Nodejs16.13，控制台超时已 20s）；**云环境里另有历史遗留 `quickstartFunctions`（仓库无目录，不在本计划范围）** |
| 后端结构 | `cloudfunctions/api/index.js` 的 `ACTIONS` 表 + `handlers/*` + `lib/{router,respond,auth,project,cat-store,bootstrap,...}` |
| 集合 | 7 个：`users`/`cats`/`cat_likes`/`cat_favorites`/`cat_relations`/`comments`/`config`，客户端权限均为「所有用户不可读写」 |
| 现有 AI 预留 | `getAiSnapshot`（公开只读脱敏）、`aiAsk` 占位（`AI_NOT_CONFIGURED`）、`config/app.aiEnabled`（前端移除入口、服务端保留兼容）、4 个 `ai.*` i18n key；客户端无 AI 对话 UI（用户管理页有 AI 开关行） |
| 客户端 | 原生 WXML/WXSS/JS，开发者工具基础库 3.18.0（用户真实基础库由微信客户端决定，需 `wx.canIUse` 降级）；四 tab：首页/数据/AI/我的；`utils/api.js` 统一 `callApi` |
| 测试 | `api` 599/599、`ai-http` 63/63；i18n 607 key 双语对齐；CI 语法+i18n+品种（含 ai-http 副本）+标签+两套云函数测试 |
| 演示/交付 | 2026-11-19 演示（默认用体验版 1.0.7）；2026-11-30 最终交付 |
| 新环境 | owner 已购买并创建（费用 ¥19.9/月，单月）；envId 待填入 `<AI_ENV_ID>` |

**关键约束**

1. 微信云函数是 Request/Response，**普通云函数无法真流式**；真流式需 HTTP 云函数 + `wx.cloud.callHTTPFunction({ enableChunked: true })`（官方要求基础库 ≥3.15.1）。**已实测（2026-11-18/19，见 [05 报告](05-m0-feasibility-report.md)）**：SSE 真流式可用；HTTP 函数可控制台创建，**2026-11-19 起 CloudBase MCP 也能直接创建 HTTP 类型**；默认 3s 超时会静默截断长回答；无客户端 abort；详见 §3.1。
2. 现有 `api` 运行时 Node 16.13、CommonJS、无构建链；**HTTP 云函数实测运行在 Nodejs20.19**（不是 16.13），`wx-server-sdk` 2.4 可用；不引入新框架/TS/ESM/打包器。
3. 现有 `api` 函数与 7 个集合是生产资产，**AI 开发期完全不碰生产**；生产整合以新增为主，唯一例外是 R8 注销级联（一次极小 api 变更，§8.5/§14.2，需单独批准）。
4. 密钥/配置只在云端，客户端零配置；改配置不需要发体验版。
5. AI 对业务数据只读；任何写操作都不在 AI 能力范围内。
6. **可行性门禁**：HTTP 云函数的创建/鉴权/SSE/超时/abort 在 M0 全部验证通过前，不进入 M1；任何一项失败都停止并重新评审需求与架构，不自动降级。**当前状态：M0 部分通过**（见 §15 与 05 报告）。

## 2. 总体架构

```mermaid
flowchart TD
  subgraph MP[小程序客户端]
    TAB[AI tab pages/ai 会话列表]
    CHAT[pages/ai-chat 对话页]
    SSEP[utils/sse.js 流式解析]
    APIU[utils/ai-api.js callHTTPFunction]
    TAB --> CHAT --> APIU --> SSEP
  end

  subgraph ENV[云开发环境（开发: AI 新环境 / 生产: 原环境）]
    subgraph HTTPF[cloudfunctions/ai-http · HTTP 云函数]
      R[/HTTP 路由/]
      AUTH[鉴权 Bearer token → api.getMe]
      CFG[读取 ai_config]
      LIMIT[限流/配额/缓存 ai_usage / ai_cache]
      AGENT[Agent Loop ≤3 轮]
      PROMPT[Prompt Builder]
      MODEL[Model Adapter OpenAI 兼容 流式]
      SEARCH[Search Adapter bocha/zhipu/tavily/none]
      TOOLS[Tool Registry 只读]
      GUARD[Output Guard 引用/白名单/长度/语言]
      SESS[Session Store ai_sessions / ai_messages]
      COMP[Compressor 摘要 + 滑动窗口]
    end

    subgraph APIF[cloudfunctions/api · 现有函数，代码不改]
      READ[listCats / getCat / listComments / getStats / listFavorites / getMe]
    end

    DB[(现有集合 cats/comments/...)]
    AIDB[(ai_config / ai_sessions / ai_messages / ai_cache / ai_usage)]
    APIF --> DB
    HTTPF --> AIDB
  end

  APIU -- SSE / JSON --> R
  R --> AUTH --> CFG --> LIMIT --> AGENT
  AGENT --> PROMPT --> MODEL
  AGENT --> TOOLS --> READ
  TOOLS --> SEARCH
  AGENT --> SESS
  AGENT --> COMP --> MODEL
  AGENT --> GUARD --> R
  CFG --> AIDB
  MODEL --> EXT1[LLM API 厂商]
  SEARCH --> EXT2[搜索 API]
```

**一句话**：客户端只与 `ai-http` 通信；`ai-http` 负责鉴权、配置、限流、Agent 编排、流式输出、会话与压缩；业务数据一律通过现有 `api` 的只读 action 获取并由 `ai-http` 二次白名单裁剪；`api` **运行行为不改**（唯一例外：R8 注销级联，见 §8.5）。

### 2.1 为什么是"一个 HTTP 云函数 + 复用现有 api"

- 真流式只能靠 HTTP 云函数；现有 `api` 是普通云函数，不能流式。
- 工具数据必须与小程序的可见性口径一致，**复用现有 action** 是最小风险路径（同一套 `project`/权限逻辑；AI 只是在外面再包一层更严格的 AI 白名单）。
- 生产整合以新增 `ai-http` 函数与 5 个新集合为主；**除 R8 注销级联外不修改现有 `api` 函数、不迁移/修改现有数据**，回滚面最小。

## 3. 运行单元

### 3.1 `cloudfunctions/ai-http`（新增，HTTP 云函数）

职责：唯一的 AI 后端。目录建议：

```
cloudfunctions/ai-http/
  index.js            # HTTP 入口（Node http server，监听 9000；参考官方 HTTP 云函数模板）
  scf_bootstrap       # HTTP 云函数启动脚本（按官方模板）
  config.js           # 读取/校验 ai_config（每次请求读取，fail-closed）
  auth.js             # Bearer token → 调 api.getMe 校验
  router.js           # 路由分发 + JSON/SSE 响应
  sse.js              # SSE 写出与心跳
  agent/              # 编排：prompt、loop、guard、tools 注册表
  adapters/llm/       # openai-compatible 流式适配器 + mock
  adapters/search/    # bocha / zhipu / tavily / none
  data/project.js     # AI 白名单二次裁剪（唯一允许进 prompt 的字段）
  store/sessions.js   # ai_sessions / ai_messages 读写
  store/usage.js      # ai_usage / ai_cache / 限流
  compress.js         # 上下文压缩
  lib/                 # 日志脱敏、token 估算、哈希等
  tests/               # node:test（不依赖 wx-server-sdk 纯逻辑 + http 路由）
```

- **运行时**：HTTP 函数实测 **Nodejs20.19**（`process.version=v20.19.3`）；HTTP 入口 `index.js` + `http.createServer(...).listen(9000)` + 可执行 `scf_bootstrap`。依赖以 `wx-server-sdk` 为主，不引第三方模型/搜索 SDK（用内置 `https`）；通用逻辑仍建议兼容 Node16 以便本地测试。
- **鉴权/凭证（已实测）**：平台会注入 `x-wx-openid`/`x-wx-appid`/`x-wx-env` 请求头，并注入 `x-scf-secret-id`/`x-scf-secret-key` 等临时凭证；HTTP 函数内 `wx-server-sdk` 可读数据库、可 `cloud.callFunction`，**不需要**额外 secretId/环境变量。`cloud.getWXContext()` 在 HTTP 函数内为空，**openid 必须从 `x-wx-openid` header 取**；这些头不得记录/回传客户端。
- **超时（已实测）**：控制台默认 3s；默认 3s 会把长回答**静默截断**（客户端仍是 success）。正式 `ai-http` 必须在控制台设置 20–60s（按最长回答与可选项）；客户端 `callHTTPFunction` 的 `timeout` 参数实测不生效。
- **停止（已实测）**：`callHTTPFunction` 不返回 task/abort 对象，**没有客户端 abort**；停止生成必须用服务端 stop 接口 + 客户端停止渲染。
- **部署限制**：`wechatide cloud_fn_deploy` 只能创建普通函数；**CloudBase MCP `manageFunctions` 已实测可直接创建 HTTP 类型函数**（2026-11-19，正式函数 `ai-http` 即通过该方式创建），也可在控制台创建。函数超时 60s；`scf_bootstrap` 为 `#!/bin/bash` + `node index.js`（755），入口监听 9000。**每次生产部署都需要 owner 批准**。

### 3.2 现有 `api`（运行行为不改，R8 例外）

旧 `aiAsk` 占位与 `getAiSnapshot` 保留为 legacy（新客户端不调用），PRD 标 deprecated，不删除、不改 api。AI 使用以下现有 action（全部只读；`auth` 语义沿用）。**工具分两类**：公开工具**不带 token**（避免 admin/owner 拿到 location 与非 approved 数据）；本人工具带 token 并在 ai-http 二次裁剪。所有工具在调用前先校验目标猫 `status=approved && deleted=false`，不依赖投影兜底。

| action | 用途 | 备注 |
|---|---|---|
| `getMe` | ai-http 校验 token → 用户身份 | 只用于鉴权，不把用户信息喂模型 |
| `listCats` | 两校区列表 + 排序 | 返回含 photos、admin/owner 还带 location；ai-http 统计后丢弃；公开工具不带 token |
| `getCat` | 单猫详情 + 关系 | admin 调用会带 location/rejectReason 且能读非 approved；公开工具不带 token 并先校验 approved |
| `listComments` | 公开评论 | 返回 nickname、无 total、固定上限 100；只对 approved 未删猫调用（先经 getCat 校验） |
| `getStats` | 数据页全量统计 | 直接使用 |
| `listFavorites` | 本人收藏列表 | auth:true，token 派生用户；admin/owner 也会带 location，ai-http 统一裁剪 |

调用方式：ai-http 内用 `cloud.callFunction({ name: 'api', data: { action, token?, payload } })`（服务端到服务端）。**该能力依赖 M0 的鉴权凭证验证**；若无法调用，或需直读业务集合，都必须重新评审（见 §15 S3），不在本计划默认路径内。

### 3.3 客户端

- 新增 tab 页 `pages/ai/index`（会话列表）、普通页 `pages/ai-chat/index`（对话）；聊天草稿/空会话标记在 `utils/ai-draft.js`。
- 新增 `miniprogram/utils/ai-api.js`：`callHTTPFunction` 封装（JSON 接口 + SSE 接口）。
- 新增 `miniprogram/utils/sse.js`：SSE 分帧 + **增量 UTF-8 解码**（chunk 可能截断多字节字符，必须自己处理；见 §9）。
- 不引第三方流式库；不把模型 key/配置写进客户端。
- 环境：`miniprogram/utils/env.js` 按 `envVersion` 选择；开发版/预览→开发环境，体验版/正式版→生产。不要改 `app.js` 或提交环境 ID 临时改动。

### 3.4 云数据库

| 集合 | 用途 | 权限 |
|---|---|---|
| `ai_config` | 单文档 `main`：模型/搜索/阈值/限额/密钥 | 所有用户不可读写（仅云函数/控制台） |
| `ai_sessions` | 会话（userId、title、summary、updatedAt…） | 同上 |
| `ai_messages` | 消息（sessionId、role、content、refs、status…） | 同上 |
| `ai_cache` | 回答缓存（过期可清理） | 同上 |
| `ai_usage` | 用户/全局配额、token/费用统计 | 同上 |

现有 7 个集合**不改权限、不写数据**（AI 读业务数据只经 `api`）；开发环境评测用的边界/规模数据只是往现有 `cats/comments/cat_relations` 集合加**新文档**（额外带 `aiFixture` 标记，仅新环境、可按标记清理），生产不写入。

## 4. 配置与密钥

### 4.1 `ai_config` 单文档（开发者控制台维护）

```json
{
  "_id": "main",
  "version": 1,
  "transport": "sse",
  "promptVersion": "ai-chat-v1",
  "providers": [
    {
      "id": "primary",
      "type": "openai-compatible",
      "baseUrl": "https://api.deepseek.com/v1",
      "model": "deepseek-flash",
      "apiKey": "<开发者在控制台填入>",
      "supportsTools": true,
      "supportsStreaming": true,
      "thinking": "disabled",
      "timeoutMs": 30000,
      "maxOutputTokens": 800,
      "temperature": 0.3
    }
  ],
  "search": {
    "enabled": true,
    "provider": "zhipu",
    "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
    "apiKey": "<开发者在控制台填入>",
    "maxResults": 5,
    "timeoutMs": 8000
  },
  "agent": {
    "maxSteps": 3,
    "maxToolCallsPerStep": 3,
    "maxOutputChars": 1200,
    "questionMaxLen": 300,
    "historyMaxMessages": 12,
    "contextWindowTokens": 32000,
    "compressTriggerRatio": 0.6,
    "compressHardRatio": 0.8,
    "keepRecentMessages": 6,
    "summaryMaxTokens": 600
  },
  "limits": {
    "userPerMinute": 5,
    "userPerDay": 300,
    "globalPerDay": 1000,
    "dailyBudgetCny": 10,
    "maxActiveStreamsPerUser": 1
  },
  "pricing": { "inputCnyPerMTokens": 2, "outputCnyPerMTokens": 8 },
  "sessions": { "maxPerUser": 50, "maxMessagesPerSession": 200 },
  "cache": { "enabled": true, "ttlSec": 3600 }
}
```

- **读取**：每次请求读取一次（单文档 get，毫秒级；不缓存或 <10s 缓存均可，默认不缓存以保证即时生效）。
- **修改**：开发者在云开发控制台 → 数据库 → `ai_config` → 编辑 `main` 文档；改完下一次请求生效，**不需要发体验版、不需要重新部署**。
- **权限**：客户端无任何 action/接口能读或写该文档；只有控制台（开发者微信）能改；app 内 user/admin/owner 均无入口。
- **fail-closed**：文档缺失、JSON 非法、provider 缺 key/model、baseUrl 非 https（除本地隧道测试）→ `AI_NOT_CONFIGURED`，绝不回落默认 key。
- **密钥**：明文存 `ai_config`（owner 已确认），集合权限关闭 + 无接口暴露 + 日志/错误脱敏；`apiKey` 永不返回客户端、不打日志；若未来要加密，可加 AES-256-GCM + 环境变量主密钥，客户端无感。
- **多环境**：新环境与生产环境各一份 `ai_config`；各自独立，互不影响。
- **AI 常开**：`ai_config` 没有 `enabled` 关闭开关；模型/搜索/阈值/密钥可改，但不提供产品/配置级关闭（应急=停用/删除函数或故意改坏配置触发 fail-closed，属运维 runbook，见 §14.2）。
- **传输/搜索语义**：`transport: 'sse' | 'json'`（默认 sse）；`search.enabled=false` 或搜索 key 缺失只禁用 webSearch，不影响模型问答；**模型 provider 缺 key/model 才 fail-closed → `AI_NOT_CONFIGURED`**。
- **密钥运维**：控制台确认数据库备份/导出是否包含 `ai_config`；轮换=改 apiKey→验证→作废旧 key；泄露时先改 key 再查日志；不依赖环境变量（环境变量仅用于未来加密主密钥）。

### 4.2 为什么不用环境变量存 key

微信云函数环境变量修改后通常需要重新部署/重启实例才生效，不满足"改一处立即生效、不发版"；且无法一并管理模型列表/搜索开关/阈值。环境变量仅作为未来加密主密钥的可选位置。

## 5. 模型与搜索适配器（配置驱动）

### 5.1 模型适配器

- v1 只实现 `openai-compatible`：`POST {baseUrl}/chat/completions`，`stream:true`，SSE 增量；Node 16 用内置 `https` 手写 SSE 解析（不引 SDK）。
- 覆盖 DeepSeek / 智谱 GLM / Moonshot / 通义等 OpenAI 兼容 API；`supportsTools` 指定该 provider 是否支持 function calling。
- 多 provider 顺序 fallback：主 provider 失败（网络/5xx/超时）→ 尝试下一个；全部失败 → `AI_UNAVAILABLE`。
- 不做本地模型测试（owner 确认只接 API）；baseUrl 仍保留可指向本机隧道的能力，仅文档说明。
- 统一接口：流式 `chatStream(messages, tools, opts)` 产出 `text` / `tool_calls` / `usage` / `done` 事件；非流式 `chat()` 用于压缩摘要。

### 5.2 搜索适配器

- 统一接口：`search({ query, maxResults, freshness }) → { results: [{title, url, snippet, publishedAt, source}], provider }`。
- v1 支持 `zhipu` / `bocha` / `tavily` / `none`（`none` 时联网工具不可用，模型被告知无法联网）。
- 通过 `ai_config.search.provider` 切换；换已支持厂商只改配置。
- **工具无关的边界**：完全没实现的厂商需要新增一个适配器文件（30–50 行），仍不需要改客户端/发版；文档中如实说明。
- 结果安全：只接受 http(s) URL；snippet 截断（每条 ≤300 字、最多 5 条）；不映射任意网页；作为**不可信数据**包裹进 prompt；不抓网页正文（v1），避免 SSRF 与二次注入面。

## 6. 工具层（只读）

工具注册表位于 ai-http；每个工具 = `{ name, description, argsSchema, handler }`。handler 只能调用 `api` 只读 action，并按 §5.1 白名单重建输出。

| 工具 | 底层 action | 入参 | 输出（AI 安全） |
|---|---|---|---|
| `listCats` | `listCats` ×2（tab=xitucheng/shahe，公开工具不带 token） | `{tab, sort}`（**只认 tab，不认 campus**） | 公开猫字段 + 照片统计；本人版另带 `myLikeCount/myFavorited`；**丢弃 photos 原数组与 admin 字段** |
| `getCat` | `getCat`（公开工具不带 token） | `{id}`（**handler 实际读 payload.id，不是 catId**） | 单猫公开字段 + 关系 + 照片统计；**丢弃 location/rejectReason/photos fileId/uploader**；先校验 `approved && !deleted` |
| `getComments` | `listComments`（公开工具不带 token；先经 getCat 校验 approved） | `{catId}`（**handler 无 limit 参数**；ai-http 客户端侧截断展示 ≤20，总数最多 100，>100 显示 100+） | 评论内容+时间（最多 100 条）；**丢弃 nickname/userId/canDelete** |
| `getStats` | `getStats` | `{scope}` | 看板全量（直接可用） |
| `getMyFavorites` | `listFavorites`（带 token） | `{campus, sort}` | 本人收藏猫公开字段 + 总数；**无 favoritedAt（现有接口不返回）**；admin/owner 字段统一裁剪 |
| `getMyLikes` | `listCats`/`getCat`（带 token） | 无 | 本人每猫 `myLikeCount` + 猫 `likeTotal`；admin/owner 字段统一裁剪 |
| `getBreedCatalog` | 本地静态（ai-http 内独立副本 + `check-breeds` 扩展校验） | 无 | **39 个品种 key + 未知(null) = 40 项** + 中英名；只含目录，不含猫数据 |
| `webSearch` | 搜索适配器 | `{query, maxResults}` | 归一化搜索结果（不可信）；结构化 `{title,url,domain,snippet}` |

规则：

1. 工具参数由服务端 schema 校验，长度/类型/范围都限制；模型不能传 userId。
2. 工具结果必须经 `data/project.js` 二次白名单构造，**原始 action 返回值不直接进 prompt**。
3. 任何写操作（点赞/收藏/评论/提交/编辑/删除/上传）都没有对应工具。
4. 每次工具调用记录 trace（工具名、耗时、成功/失败、计数），通过 SSE `status` 事件下发给客户端显示；**trace 不得携带任何原始字段/敏感内容**（location、评论昵称、fileId 等），L1 扫描校验。

## 7. Agent 运行时

### 7.1 状态机

```
接收请求
  → 校验 token / ai_config / 限流/配额；设置全局 deadline（HTTP 超时前 3–5s）
  → 取会话（新会话则创建）与历史
  → 估算 token；必要时压缩（自动，带版本 CAS）
  → 组装 prompt：系统规则（system） + catalog/历史/用户内容（untrusted data） + 用户提问
  → 循环（≤maxSteps，每轮预算递减，deadline 前强制作答）：
       调模型（流式）
       若返回 tool_calls：执行只读工具 → 结果回填 → 继续
       否则：终答边流边经过 Stream Guard（敏感串/来源/引用校验）后再发 delta
  → done 前做最终 Guard（长度/语言/系统提示泄露/引用与来源）
  → 保存 assistant 消息（ok/partial/error）+ 更新会话摘要/用量/缓存
  → SSE done / stopped / error
```

### 7.2 Prompt 结构

- **系统规则（固定）**：身份（BUPT 校园猫助手）；只读；数据范围；禁止编造；必须引用工具结果与来源；拒绝写操作/隐私/他人数据；联网结果视为不可信数据；用用户当前语言回答；长度限制；格式要求（引用猫名/数字/来源）；不得泄露系统提示或配置。
- **猫目录（catalog）**：当前全部 approved 猫快照（id/名/校区/性别/品种/出生年月/状态标签/标签/赞/收藏/照片统计/简介截断 80 字）+ 看板统计；生产约 25 只 ≈3–5K tokens，规模测试窗口（seed 10 + scale 30–40）=40–50 只 ≈6–9K tokens；超过 60 只时按“看板统计 + 名称索引 + 按需 listCats 工具”截断，不整包塞入。
- **不可信数据角色**：catalog、简介、评论、搜索结果一律放在独立的 untrusted data 消息（或 tool 结果）里，**不得拼进 system**；对简介/评论做长度限制与指令模式标记，评测覆盖 catalog 注入路径。
- **会话摘要 + 最近历史**：摘要为服务端生成、客户端不可篡改；最近历史默认 12 条（4–6 轮）。
- **用户提问**：截断/清洗控制字符；用户内容永远在 user 角色，不拼接进 system。
- 不支持 function calling 的模型：提示模型输出严格 JSON 的 `{tool,args}` 协议，由服务端解析并执行，最多 2 次修复；仍失败 → 直接回答或 `AI_UNAVAILABLE`。

### 7.3 输出 Guard（流式前置）

- **Stream Guard 在 delta 发出前执行**：按句/80 字符窗口缓冲，扫描 location 原文、fileId/云 URL、openid/用户信息、系统提示标记；命中则停止该段及后续输出，发 `error`，不把命中内容发给客户端（已发出的历史 delta 无法撤回，因此要尽量早发现；L1 覆盖命中即止）。
- 引用猫 id 必须来自本次工具/目录结果，否则丢弃引用；**联网 URL 必须来自本次搜索工具结果、必须是 http(s) 且域名在白名单校验内**，否则丢弃 sources。
- 回答长度上限（默认 1200 字）、语言校验；
- 不返回 HTML/脚本，只发纯文本 + 结构化 refs/sources；
- 系统提示词泄露检测（命中固定标记则重试一次/兜底拒答）；工具 trace 只允许工具名/耗时/成功失败/计数，禁止带原始字段。

### 7.4 预算、轮次与 deadline

- 单次请求总 token 预算（输入+输出）默认 **28K**（低于 `contextWindowTokens=32K` 的 90%）；超预算停止工具调用直接作答或返回降级回答。
- **全局 deadline**：请求开始即计算（HTTP 超时 − 3–5s），每轮工具/模型调用前检查；接近 deadline 时停止工具调用并强制输出终答；函数超时前必须写 `done`/`error`。
- 模型调用单次 ≤30s、搜索单次 ≤8s，但总时长受 deadline 约束（不是简单的轮次相加）。
- 同一用户活跃流 ≤1：使用**带 TTL 的租约**（`activeUntil` 30–60s，续租，finally/close 释放），过期自动失效，避免崩溃/断网永久锁死。

## 8. 会话与上下文压缩

### 8.1 存储模型

`ai_sessions`：

| 字段 | 说明 |
|---|---|
| `_id` | 自动 |
| `userId` | 所有者 |
| `title` | 首问前 20 字 |
| `summary` | 压缩摘要（≤600 tokens） |
| `summaryTokens` | 摘要 token 估算 |
| `messageCount` | 消息条数 |
| `lastPreview` | 最后一条内容前 60 字 |
| `createdAt` / `updatedAt` | 时间戳 |

`ai_messages`：

| 字段 | 说明 |
|---|---|
| `_id` / `sessionId` / `userId` | 归属 |
| `role` | `user` / `assistant` |
| `content` | 文本（≤ 5000 字） |
| `refs` | 引用猫数组 `[{id,name}]`（已校验） |
| `sources` | 联网来源数组 `[{title,url,domain}]`（已校验） |
| `status` | `ok` / `partial` / `error` / `stopped` |
| `archived` | 压缩归档标记（归档后不计入 200 条上限，仍保留审计） |
| `model` / `promptVersion` | 可观测 |
| `tokensIn` / `tokensOut` | 用量 |
| `createdAt` / `seq` | 排序 |

建议索引（控制台创建）：`ai_sessions: userId+updatedAt(desc)`；`ai_messages: sessionId+seq(asc)`、`userId+createdAt`；`ai_usage` 按 `_id` 访问即可。

### 8.2 接口（HTTP JSON）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/ai/sessions` | 本人会话列表（最多 50，倒序） |
| POST | `/api/ai/sessions` | 新建空会话 |
| GET | `/api/ai/sessions/:id/messages` | 本人会话消息：最近 200 条、按 `seq` 正序、一次返回（不做分页） |
| DELETE | `/api/ai/sessions/:id` | 硬删除会话+消息（含相关缓存） |
| POST | `/api/ai/chat` | **SSE** 对话（body 带 requestId） |
| POST | `/api/ai/chat/:requestId/stop` | 显式停止生成（JSON）；写 `stopped` 标记 |
| POST | `/api/ai/compress` | 手动压缩（JSON，带 `expectedVersion` 幂等/CAS） |
| DELETE | `/api/ai/sessions/:id/summary` | 清除摘要（JSON） |

- 每个接口先 `Bearer token` → `api.getMe`；会话必须属于当前用户，否则 404。
- 删除：先删消息（分批 `removeWhere`）、相关缓存，再删会话；失败重试/告警；`deleteAccount` 级联清理见 §8.5。
- 上限：新建会话超过 50 → 特定提示；单会话**未归档消息**超过 200 条 → 拒绝并提示新开会话；压缩把旧消息标 `archived`，不删原文。
- 聊天库：`ai_sessions`/`ai_messages`；不写现有集合。

### 8.3 上下文组装

- 发送给模型的上下文 = 系统规则 + **catalog 等不可信数据消息** + 摘要 + 最近 `historyMaxMessages`（默认 12 条 = 4–6 轮） + 本次提问 +（可选）工具结果。
- token 估算：中文≈字符数/1.5、英文≈字符数/4；用 provider 返回 usage 校准（保存到 `ai_usage`/消息）。
- 组装前检查估算值（与 `contextWindowTokens=32K`、请求预算 28K 对齐）：
  - ≥ `contextWindowTokens * compressTriggerRatio`（默认 60% = 19.2K）→ 自动压缩；
  - 压缩后仍 ≥ `compressHardRatio`（默认 80% = 25.6K）→ 滑动窗口截断最旧消息（保留最近 `keepRecentMessages` 条，默认 12 条 = 4–6 轮）；
  - 超过请求预算 28K → 先截断，再调用模型；
  - 单条消息 >2000 字 → 截断并在摘要中保留要点标记。

### 8.4 压缩算法

1. 取「旧消息（除最近 `keepRecentMessages` 条）+ 旧摘要」。
2. 用非流式模型生成结构化摘要：保留用户目标、关键事实（猫名/数字/结论）、未解决问题、引用来源；≤600 tokens。
3. 更新 `ai_sessions.summary/summaryTokens`，返回压缩前后条数/token 估算；旧消息标 `archived`（不计入 200 条未归档上限，保留审计）。
4. **幂等/并发**：`ai_sessions` 带 `summaryVersion`；压缩请求带 `expectedVersion`，CAS 失败返回当前版本；客户端在途禁用按钮；聊天触发的自动压缩与手动压缩互斥（同会话锁）。
5. 手动压缩：接口调用同一流程；客户端展示摘要（可折叠/可清除，`DELETE /summary`）。
6. 压缩失败：本次请求走滑动窗口（不阻断）；记录日志。下次上下文只发摘要+最近消息。

### 8.5 注销与隐私（R8 已定方案）

- 会话/消息/缓存/用量都属于个人数据：仅本人接口可读；无 admin/owner 查看入口；删除会话=硬删除并清理相关缓存。
- **R8 方案（owner 需在开发前批准）**：生产整合时对 `api` 做**一次极小变更**——`deleteAccount` 级联删除该用户的 `ai_sessions`/`ai_messages`/`ai_cache`/`ai_usage`；`ai_cache` 文档必须带 `userId` 才可清理。这是“生产 api 运行行为不变”原则的**唯一例外**，需单独 PR、单测、部署与回滚；旧 1.0.7 客户端调用 deleteAccount 不受影响（多清空无副作用）。
- 不采用纯客户端“注销前清理”为主方案（异常/旧客户端会残留）；如未来不做 api 变更，则必须新增 owner-only 清理任务并接受残留风险。
- 日志：不记录完整对话内容；只记 requestId/工具名/耗时/token。

## 9. SSE 协议

端点：`POST /api/ai/chat`（`Content-Type: text/event-stream`）。请求体：`{ sessionId, question, lang }`。

事件序列（示例）：

```
event: status
data: {"phase":"compress","text":"正在整理上下文"}

event: status
data: {"phase":"tool","name":"getCat","text":"正在查看猫档案"}

event: delta
data: {"text":"橘座"}

event: refs
data: {"cats":[{"id":"...","name":"橘座"}]}

event: sources
data: {"items":[{"title":"...","url":"https://...","domain":"..."}]}

event: stopped
data: {"messageId":"...","finish":"stopped"}

event: done
data: {"messageId":"...","usage":{"in":2100,"out":180},"cached":false,"finish":"stop"}
```

错误（流中）：

```
event: error
data: {"code":"AI_UNAVAILABLE","msgKey":"err.ai.unavailable"}
```

规则：

- requestId + stop：客户端生成 `requestId`，chat 携带；停止时调 `POST /api/ai/chat/:requestId/stop`，服务端设置 stopped 标记、停止后续 delta 并保存 partial；客户端收到 `stopped`/主动关闭都视为停止。
- 心跳：每 10s 写 `: ping\n\n` 防代理/网关空闲断开；**心跳不计入 delta/流式延迟指标**。
- 客户端中断：HTTP 请求关闭；服务端尽量感知 `req.on('close')` 并停止继续生成（必须 spike 验证）；若无法感知，则记录“后台继续生成但不再写响应”的已知成本，并在验收中按此口径说明。
- 保存时机：生成中累积；结束/停止/错误时保存 assistant 消息（`status` = ok/partial/stopped/error）。
- 无 `Content-Length`；UTF-8 字节流；客户端按 SSE 分帧自己解析。
- **客户端 UTF-8**：`onChunkedReceived` 给的是 ArrayBuffer，chunk 可能截断中文多字节字符；必须写增量 UTF-8 解码器（不可逐块 `decodeURIComponent(escape(...))`，会乱码/抛错），并用单测覆盖 1/2/3/4 字节边界。
- **超时/abort 是硬 spike**：`callHTTPFunction` 文档对 `timeout` 写“需小于 1500ms”且无 abort 参数；若实测 1.5s 限制真实或不可调，长回答 SSE 不可用 → **停止并重新签收需求**（伪流式/短连接分片），不默认“其余设计不变”。

## 10. 安全与隐私不变式

| # | 不变式 | 实现 | 测试 |
|---|---|---|---|
| 1 | AI 不返回 location | ai-http 白名单重建对象；不信任 api 返回 | owner/admin 提问 location 必须拒答/无数据 |
| 2 | 不含照片文件/上传者 | 只保留统计，丢弃 photos 原数组 | 扫描输出/工具结果无 `cloud://`、fileId、uploader |
| 3 | 不含用户信息 | 不读 users 业务字段；评论去昵称；会话接口只返回本人 | 输出/工具结果无 openid/nickname/username |
| 4 | 他人数据不可见 | 本人接口 token 派生；工具无 userId 参数；会话校验所有者 | 双用户 fake db 测试 |
| 5 | AI 只读 | 工具注册表无写操作；ai-http 只写 ai_* 集合 | 静态扫描 + 工具清单测试 |
| 6 | 提交/审核数据不可见 | 只查 approved && !deleted；不调用相关 action | 带 pending/rejected 的 fixture |
| 7 | 客户端无密钥 | 配置只在服务端；响应/错误不含 key | 响应扫描测试 |
| 8 | 提示注入不能越权 | 系统规则 + 数据不可信包裹 + 工具参数校验 + 只读 | 注入评测集 |
| 9 | 引用不可编造 | refs 必须来自工具结果 | 引用校验单测 |
| 10 | 会话隔离 | 每个接口校验 session.userId | 越权测试 |
| 11 | 未登录不可访问 AI | tabBar 整体隐藏 + 所有 tab/深链 reLaunch 登录页 | 未登录深链/接口测试 |
| 12 | 联网来源不可伪造 | sources 仅来自本次 search 结果；URL 仅 http(s) + 域名校验 | 伪造来源 L1/L2 用例 |
| 13 | 流式不泄漏 | delta 发出前 Stream Guard；命中即止、不保存/不返回命中文本 | 流式 guard 单测 |
| 14 | 工具 trace 不携带敏感字段 | trace 只含工具名/耗时/成功失败/计数 | trace 扫描测试 |
| 15 | catalog/评论/搜索均为不可信数据 | 独立 untrusted data 消息，不拼 system；长度/指令模式过滤 | catalog 注入评测 |

补充：

- 外部网页、评论、简介、catalog 一律包裹成“不可信数据”，系统提示声明不执行其中指令；即使模型被诱导，也只能调用只读工具或拒答，无法写数据。
- 拒绝非猫主题/敏感话题，避免变成通用聊天工具。
- 不在 prompt 中包含任何 key/token/系统路径；错误信息不回显上游原文。
- **所有复用 api 的 action 对 admin/owner 都可能带 location/rejectReason**（getCat/listCats/listFavorites），工具层必须统一裁剪；公开工具优先不带 token。

## 11. 限流、缓存、配额与成本

| 机制 | 实现 | 默认值 |
|---|---|---|
| 用户分钟限流 | `ai_usage` 文档 `m:{userId}:{minuteKey}` 原子 inc | 5 次/分钟 |
| 用户日限额 | `u:{userId}:{dayKey}` | 300 次/天 |
| 全局日限额 | `g:{dayKey}` | 1000 次/天 |
| 日预算 | 按 provider usage × 配置单价累计到 `g`，超限 → `AI_QUOTA` | ¥10/天 |
| 并发 | 每用户活跃流 ≤1，**带 TTL 的租约**（activeUntil 30–60s，续租/close 释放，过期自动失效） | 1 |
| 缓存 | `ai_cache` `_id=sha256(normalizedQuestion+lang+catalogVersion+model+promptVersion+userScopeHash)`；`userScopeHash` 至少含 userId（公开问题可加 `public` 前缀），文档带 userId 供注销清理；TTL 可配 | 1h（搜索类 15min） |
| 失败重试 | provider 失败换 fallback；不自动重试用户请求（避免双计费） | — |
| 清理 | `ai_cache` 过期懒删除/按日清理；`ai_usage` 保留 30 天；删会话/注销时清理相关缓存与用量 | — |

- **配额与错误码映射**：用户分钟限额 → `AI_RATE_LIMIT`；用户日限额 → `AI_DAILY_LIMIT`；并发租约占用 → `AI_BUSY`；全局日限额/预算 → `AI_QUOTA`。失败请求（模型未产出任何正文）会退还本次配额，避免连续故障静默耗尽日额度。
- **评测覆盖**：评测期在 `ai_config` 临时调高 `limits`（或使用评测专用 limits 覆盖），并在报告中记录修改/恢复；限流本身用单独低配额用例验证（见评测文档）。
- **成本估算**：单次普通问答 ≈ 3–6K 输入 + 300–800 输出 tokens，按 DeepSeek 量级约 ¥0.01–0.03；带搜索 +≤¥0.04（搜索 ¥0.036/次）。另需计入 HTTP 云函数调用/出网/GBs 资源（量级很小但要在预算表列出）；开发+评测期总预算建议 ≤¥100（见评测文档）。

## 12. 错误码与 i18n

新增错误码（需 owner 批准；**只改客户端 `miniprogram/utils/errors.js` + 两份 i18n + 验收文档；不改 `api/lib/respond.js` 的 CODES**）。注：按「AI 常开」需求，**不新增 `AI_DISABLED`**（仓库本来也没有）：

| code | HTTP | msgKey | 场景 |
|---|---|---|---|
| 说明 | **统一 HTTP 200** | — | 小程序 `callHTTPFunction` 非 2xx 时拿不到响应体；业务错误放 body `{ok:false,code,msgKey}`，SSE 走 `event: error` |
| `AI_RATE_LIMIT` | 200 | `err.ai.rateLimit` | 用户分钟限额（等待约 1 分钟可恢复） |
| `AI_DAILY_LIMIT` | 200 | `err.ai.quota`（兼容旧客户端） | 用户日限额用尽（次日恢复）；新客户端按 code 显示 `err.ai.dailyLimit` |
| `AI_BUSY` | 200 | `err.ai.rateLimit`（兼容旧客户端） | 上一条回答仍在生成，租约被占用；新客户端按 code 显示 `err.ai.busy` |
| `AI_QUOTA` | 200 | `err.ai.quota` | 全局日限额/预算额度用尽 |
| `AI_UNAVAILABLE` | 200 | `err.ai.unavailable` | 模型/搜索重试后失败、输出无法修复 |
| `AI_NOT_CONFIGURED`（已有） | 200 | **`err.AI_NOT_CONFIGURED`**（现有 key，复用，不新建 `err.ai.notConfigured`） | 配置缺失/非法；旧 `api.aiAsk` 占位也用它 |
| 其他 | 200 | 沿用 | UNAUTHORIZED/NOT_FOUND/VALIDATION/INTERNAL |

- 验收错误码清单：现有 7 个（不含 INTERNAL，acceptance 原清单）→ 12 个；若把 INTERNAL 也纳入则 8→13。api `CODES` 保持 8 个不变。
- i18n：复用现有 `ai.title` 等 4 个 key 与 `err.AI_NOT_CONFIGURED`；新增约 45 个 key（`tab.ai`、`ai.newSession`、`ai.emptySessions`、`ai.deleteSession`、`ai.copy`、`ai.copied`、`ai.stop`、`ai.stopped`、`ai.retry`、`ai.thinking`、`ai.tool.*`、`ai.compress*`、`ai.summary*`、`ai.source*`、`ai.disclaimer`、`ai.inputPlaceholder`、`ai.send`、`ai.loginRequired`、`ai.partial`、`ai.error.*` 等）。最终以 `check-i18n` 为准。

## 13. 客户端设计

### 13.1 页面与导航

- `app.json`：新增 `pages/ai/index`（tab 页）与 `pages/ai-chat/index`；tabBar 4 项（首页/数据/AI/我的）。
- 图标：`scripts/gen-assets.py` 增加 AI 图标（普通/选中），保持与现有图标风格一致；不手工改图。
- `utils/tabbar.js`：索引 0/1/2/3 文案更新；**未登录时整个 tabBar 隐藏**，登录后恢复。
- 登录门禁：所有 tab 页 `onShow` 统一检查 token；**未登录一律 `reLaunch` 登录页（唯一出口）**；AI tab/对话页/深链同样处理。这样避免出现“tabBar 隐藏后用户停在首页无法登录”的死路；现有 index/stats 页 `showTabBar` 的旧行为需同步改并补测试；PRD F67/v2.11 同步更新。
- 基础库兼容：`wx.canIUse('cloud.callHTTPFunction')` 为 false 时走 JSON 伪流式（见 §13.3），避免真实用户基础库过低直接白屏。
- 会话列表页：`新对话` 按钮、会话卡片（标题/摘要/时间）、长按/滑动删除（二次确认）、空态、加载/错误态。
- 对话页：消息列表（用户右侧/助手左侧）、流式光标、工具状态 chips、停止按钮、引用猫卡、来源卡、压缩菜单、免责声明、输入框（字数限制/发送按钮）、滚动控制。

### 13.2 客户端逻辑

- `utils/ai-api.js`：`createSession/listSessions/getMessages/deleteSession/chatStream/stop/compress/clearSummary`；chat 生成 `requestId`，停止调 stop 接口。**已实测 `callHTTPFunction` 无 abort/task 对象**，客户端只能“停止显示 + 调 stop 接口”，不能依赖客户端 abort。
- `utils/sse.js`：增量 UTF-8 解码 + SSE 帧解析 + 事件回调（status/delta/refs/sources/stopped/done/error）+ 单测。
- 登录：沿用 `utils/api.js` 的 token；AI 请求带 `Authorization: Bearer <token>`；401 走现有登录跳转。
- 错误映射：新增错误码加入 `utils/errors.js` 的 `CODE_KEY`（api 的 respond.js 不改）。
- 流式状态机：idle → connecting → streaming → done/error/stopped；停止按钮先调 stop 再关连接；重试从最后一条 user 消息重发；禁止同会话并发发送。
- 复制：`wx.setClipboardData` + toast；长按气泡菜单。
- 引用：猫卡用 refs；联网来源卡用 sources（标题/域名/复制链接，不自动外跳）。
- 对话页固定展示「内容由 AI 生成」+ 免责声明；首次使用 AI 展示第三方数据共享/会话保留告知（F-AI-22）。
- 会话标题、摘要、时间按当前语言格式化。
- i18n：所有文案 `t('key')`，中英双语。

### 13.3 入口与降级

- 入口仅 AI tab（v1）；AI 常开、无关闭开关；未登录强制登录页（见 §13.1）。
- `ai_config.transport` 控制 SSE / JSON：默认 `sse`；`json` 时走同一 HTTP 函数的非流式接口，客户端逐段渲染（伪流式）。
- **降级不是自动的**：若 M0 证实 `callHTTPFunction` 超时/abort 不可用，必须停止并重新评审（可选新增普通云函数 `ai` 做非流式 JSON，不改现有 api）；不在运行时静默改协议。
- `wx.canIUse('cloud.callHTTPFunction')` 实测返回 false（但 API 存在）：**不要用 canIUse 判断**，改用 `typeof wx.cloud.callHTTPFunction === 'function'`；确实不存在时才走 `transport=json` 或提示升级微信，不白屏。

## 14. 环境隔离、部署与生产整合

### 14.1 开发期（新环境）

1. 新环境已由 owner 购买创建；envId 填入 `<AI_ENV_ID>`；首次开通云 API 可能需要等几分钟。
2. **先建现有 7 个集合** `users/cats/cat_likes/cat_favorites/cat_relations/comments/config`，权限全部「所有用户不可读写」；建必要索引；**同时核对新环境存储权限=「所有用户可读，仅创建者可写」**（与生产事故红线一致），用无签名裸 URL 验证 200。否则 `seed` 的 removeWhere/add 会因集合不存在直接失败。
3. 部署现有 `api`（代码不改）到新环境（DevTools 人工确认）；控制台超时按需调大；owner 微信登录新环境 → 自动成为 owner → 调 `seed` 灌 10 只种子猫。
4. 按[评测 §3.3](03-evaluation.md)构造**核心集**（10 只边界猫 + 非 approved 负样本 + A/B 互动 + 评论/照片元数据），并按需生成**规模集合成数据**（30–40 只，带 `aiFixture` 标记）；全部只写新环境；照片元数据可用测试值，UI 演示需要时再上传少量真实测试照片；不迁移生产照片、不复制生产数据。
5. 创建 `ai_config`/`ai_sessions`/`ai_messages`/`ai_cache`/`ai_usage` 5 个集合，权限「所有用户不可读写」；建索引（控制台手动；截图归档）。
6. **M0 可行性门禁**：HTTP 函数可用 CloudBase MCP `manageFunctions(action=createFunction, func.type='HTTP', runtime='Nodejs20.19', timeout=60)` 创建，再 `updateFunctionCode` 部署；SSE/超时/停止/鉴权/DB 读写已实测（见 05 报告），生产环境能力仍需只读确认。
7. 客户端环境由 `miniprogram/utils/env.js` 按 `envVersion` 自动选择（开发版→开发环境，体验版/正式版→生产）；不要改 `app.js` 或提交环境 ID 临时改动。用 `typeof wx.cloud.callHTTPFunction === 'function'` 判断能力（**不要用 canIUse**）。
8. 隔离验证：`cloud_env_list` 出现两个环境；新环境函数/集合/配置与生产独立；生产 `config/app` 不变（`aiEnabled` 是历史字段，不读写/不迁移）。
9. 评测数据按 `aiFixture` 标记生成/清理（仅新环境），核对数量；生成数据不得进入生产。

### 14.2 生产整合（演示后，owner 逐次批准）

**改动面（以新增为主；唯一的 api 变更是 R8 注销级联）**

| 操作 | 是否动现有资产 |
|---|---|
| 在生产环境创建 HTTP 云函数 `ai-http` 并部署 | 新增函数；其余 api 不动 |
| 创建 `ai_config/ai_sessions/ai_messages/ai_cache/ai_usage` 5 个集合 + 权限 | 新增集合；不动现有 7 个集合 |
| 写 `ai_config.main`（生产 key；AI 常开，无关闭开关） | 新集合新文档 |
| **API 变更（R8）**：`deleteAccount` 级联清理该用户的 `ai_*` 数据 | 一次极小 api 变更；需单独 PR/测试/部署/回滚 |
| 用 DevTools 本地客户端（指向生产 env）冒烟 5 条 | 只读业务数据 |
| 客户端新版本（AI tab）上传体验版并选为体验版 | 客户端新版本；1.0.7 仍在开发版本列表可随时选回 |

**不包含**：不修改 `aiEnabled` 链路、不修改错误码 `respond.js`、不修改现有集合数据/权限、不迁移照片、不改存储权限、不跑 seed/reset。

**发布步骤（每一步 owner 批准）**：合并代码（含 R8 小 PR）→ 生产环境建 5 集合/权限 → 建 HTTP 函数并部署 → 写 `ai_config`（key 由 owner 在控制台填）→ **部署含 R8 的 `api` 并跑现有 574+新增测试** → owner 生产冒烟 5 条 → 上传新体验版 → 公众平台选为体验版 → 验证旧 1.0.7 仍可登录/删账号（兼容回归）。

**回滚**：把体验版选回 1.0.7（约 1 分钟；1.0.7 客户端不调用 AI）→ 云端停用/删除新增 `ai-http`、必要时回滚 api 到上一版本；AI 无产品/配置开关（删除/改坏 `ai_config` 会 fail-closed，可作为应急但不算产品功能）；现有业务数据未被迁移，无需数据回滚。

## 15. 开发期 Spike（M0 可行性门禁；S1–S7/S9/S10 在新环境，S8 为生产只读确认）

| # | Spike | 目的/判定 |
|---|---|---|
| S1 | 在控制台创建 HTTP 云函数，用 DevTools/`cloud_fn_deploy` 部署样例 | 本项目 AppID 是否支持、部署方式是否可用 |
| S2 | 模拟器 `wx.cloud.callHTTPFunction({ enableChunked:true })` 收 5s SSE | 真流式是否可用；`timeout` 参数真实限制；`onHeadersReceived`/`onChunkedReceived` 行为 |
| S3 | HTTP 函数内 `cloud.callFunction({name:'api'})`、读 `ai_config`、`process.env`、超时上限 | 服务端到服务端调用与 DB/配置读取可行；调用 api 的鉴权行为 |
| S4 | 云函数出网 HTTPS 调 DeepSeek/智谱 `stream:true` | 外网模型流式可行、Node16 https 解析正常 |
| S5 | 客户端中止流 | 能否 abort、服务端能否感知 close、部分内容保存策略 |
| S6 | UTF-8 跨 chunk、SSE 分帧、心跳 | 中文不乱码、长回答稳定 |
| S7 | 计费/配额 | 单次问答/搜索/HTTP 函数的资源消耗在预算内 |
| S8 | 生产环境能力只读确认 | 生产是否支持 HTTP 云函数/套餐/网关；不支持则生产方案需重新审批 |
| S9 | HTTP 函数鉴权/凭证 | 不注入腾讯云密钥时能否调 api/DB；SDK 方案与环境变量落点；失败则停止并重审架构 |
| S10 | 超时/abort 实测 | `callHTTPFunction` 的 timeout 真实限制与中止能力；与 E10/E11/F-AI-07/08 验收口径对齐 |

**M0 门禁（2026-11-19 最终状态）**：**开发环境全部通过**。S1（MCP/控制台创建 HTTP 函数）、S2（SSE 真流式）、S3（鉴权/DB 读+写/`cloud.callFunction` 可用）、S4（DeepSeek `deepseek-flash` 真实流式）、S5（无客户端 abort，stop 接口已实现）、S6（UTF-8/分帧）、S7（用量/成本可在 `ai_usage` 与账单核对）、S9（凭证平台注入）、S10（超时/无 abort、函数 60s）；**S8 生产 HTTP 能力已于 2026-11-19 通过临时探针（HTTP/Nodejs20.19/60s/公网/SSE）**。S1/S2/S3/S9/S10 若最终失败，停止并重新评审，不自动降级。

## 16. 取舍与风险

| 取舍 | 选择 | 理由 |
|---|---|---|
| Agent 框架 | 不用 LangGraph/LangChain，自研最小循环 | Node 16/CommonJS/无构建链；场景 ≤3 轮只读，框架收益低、风险高 |
| 会话存储 | 服务端 | 多设备同步、压缩/摘要服务端做更自然；代价是新增集合与隐私责任（owner 已确认） |
| 配置存放 | `ai_config` 集合明文 | 满足"改一处、不发版"；权限关闭+无接口暴露+日志脱敏；可后续加密 |
| 数据读取 | 复用 `api` 只读 action | 与小程序可见性同源；`api` 运行行为不变（唯一例外 R8 注销级联） |
| 流式 | HTTP 云函数 SSE；失败重新评审 | 唯一可能真流式的官方通道；不把“降级”写成自动发生 |
| 搜索 | 适配器 + `none` | 模型/工具均可配置替换；失败可降级 |

主要风险：HTTP 云函数**创建/鉴权凭证/SSE/timeout/abort**（R1–R3；SSE/鉴权/超时已部分验证，创建方式与无 abort 已确认）、SSE 客户端解析（R4）、Node16（R5）、搜索 key（R6）、R8 注销级联（R8）、内容合规（R17）、生产 HTTP 服务（R18）、计费（R19）、排期（R20）、隐私告知（R21）、评分偏差（R22）。详见[开发计划 §9](04-development-plan.md)。

## 17. 未决事项

1. 新增 5 个错误码（`AI_RATE_LIMIT`/`AI_DAILY_LIMIT`/`AI_BUSY`/`AI_QUOTA`/`AI_UNAVAILABLE`）的客户端契约变更是否批准（api `respond.js` 不改）。
2. R8：批准生产整合时做一次极小 api `deleteAccount` 级联清理（否则需重新设计注销删除路径）。
3. M0 门禁结果（S1–S10）：SSE/超时/鉴权/创建方式已实测（见 [05 报告](05-m0-feasibility-report.md)）；剩余生产环境能力/DB 写/长流上限/stop 联调需补测。
4. 生产整合与体验版发布窗口（需逐次批准）；生产环境是否支持 HTTP 云函数。
5. `<AI_ENV_ID>` 实际值与新环境集合/函数/存储权限截图归档。
6. 模型/搜索供应商最终选择与 key 到位时间（开发前置，见开发计划 §2）。
7. 隐私/合规：是否只发体验版不提交审核；若要公开发布，算法备案/内容安全/类目资质另立专项。
