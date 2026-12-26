# AGENTS.md — BUPT 校园猫

微信小程序（原生 WXML/WXSS/JS）+ 微信云开发。前端在 `miniprogram/`；业务后端在云函数 `cloudfunctions/api`，AI 对话后端在 HTTP 云函数 `cloudfunctions/ai-http`。不要引入新框架、构建器或包管理器工程。

## 命令（除特别说明均在本文件所在目录执行）

```bash
# 云函数单测（node:test + 内存假 db，不需要装依赖、不需要云环境）
cd cloudfunctions/api && node --test tests/*.test.js

# 只跑一个测试文件
cd cloudfunctions/api && node --test tests/delete-photos.test.js

# AI 后端单测（L1，不联网；含评测集 schema 校验）
cd cloudfunctions/ai-http && node --test tests/*.test.js

# JS 语法检查（CI 同款，注意排除 node_modules）
find miniprogram cloudfunctions -name '*.js' -not -path '*/node_modules/*' -exec node --check {} \;

# i18n 词典：中英 key 对齐、占位符一致、代码里 t() 引用的 key 都存在
node scripts/check-i18n.js

# 云端 / 客户端 / ai-http 三份品种目录一致性
node scripts/check-breeds.js

# 性格标签一致性：客户端 TAG_DEFS / MAX_TAGS、服务端 TAG_KEYS、双语 tag.*
node scripts/check-tags.js

# 重新生成内置图标/占位图（改图片资源时用；会覆盖 miniprogram/images）
python3 scripts/gen-assets.py
```

部署云函数：优先用 **CloudBase MCP**（无人工确认，`api` / `ai-http` 都适用；HTTP 函数也能直接创建，2026-11-19 实测）。`wechatide cloud_fn_deploy` 仍可用，但会返回 `pending + taskId` 需要人工在开发者工具点「确认」，不适合无人值守：

```js
// MCP：创建/更新（functionRootPath 传 cloudfunctions 目录，自动拼接函数名）
manageFunctions({ action: 'createFunction', func: { name: 'api', type: 'Event', runtime: 'Nodejs16.13', handler: 'index.main', timeout: 20, installDependency: true }, functionRootPath: '<repo>/cloudfunctions', isWaitInstall: true })
manageFunctions({ action: 'createFunction', func: { name: 'ai-http', type: 'HTTP', runtime: 'Nodejs20.19', timeout: 60, installDependency: true }, functionRootPath: '<repo>/cloudfunctions', isWaitInstall: true })
manageFunctions({ action: 'updateFunctionCode', functionName: 'ai-http', functionRootPath: '<repo>/cloudfunctions', isWaitInstall: true })
```

> HTTP 函数注意：入口 `index.js` 监听 9000，必须带可执行 `scf_bootstrap`（`#!/bin/bash` + `node index.js`，755）；部署时会把函数目录下 `node_modules` 一起打包（`ai-http` 已装 `wx-server-sdk`）。函数超时 60s；默认 3s 会静默截断长回答。AI 开发环境 `bupt-cat-ai-dev-d2flxvj1f4f2c53d`。

编译模拟器、页面点击/截图、读云数据库/云存储，用 `wechatide` 工具（`simulator_refresh`、`automation_*`、`cloud_db_read_doc`、`cloud_query_storage` 等），不要自己起服务器。没有 root `package.json`，没有 install / dev / build / lint / typecheck / format 脚本；CI 只做语法 + i18n + 品种 + 标签 + 云函数测试（见 `.github/workflows/syntax-check.yml`）。

## 架构

- `miniprogram/pages/<name>/`：页面。新增页面**必须**同步在 `miniprogram/app.json` 的 `pages` 注册，并在页面 `.json` 的 `usingComponents` 注册用到的组件。
- `miniprogram/utils/api.js`：业务后端唯一入口 `callApi(action, payload)`，自动带 storage 里的 `token`，20s 超时；服务端 `{ok:false}` 会转成带 `code` / `msgKey` 的 Error，页面用 `utils/errors.js` 的 `keyForError` 取文案 key。
- `miniprogram/utils/ai-draft.js`：AI 聊天草稿 + 新建空会话待删除标记，按 sessionId 存本地 storage；参考来源卡片只复制 URL，不做 `web-view` 外跳。
- `miniprogram/utils/ai-api.js`：AI JSON/SSE 客户端（`chatStream` 用 `wx.cloud.callHTTPFunction({ enableChunked:true })`）；`utils/sse.js` + `utils/utf8.js` 负责 SSE 分帧与增量 UTF-8（chunk 会切断中文）；停止生成只能调服务端 stop（客户端无 abort）。
- `cloudfunctions/api/index.js`：唯一云函数入口，`ACTIONS` 表把 action 映射为 `{ auth, run }`（`auth: true | 'optional' | false`）。新增 action 必须同时改这里并补测试。
- `cloudfunctions/api/handlers/`：按域拆分（cats、cats-admin、photos、comments、favorites、auth、account、admin、stats、seed、maintenance）。
- `cloudfunctions/api/lib/`：`router/respond`（统一 `{ok,data}` / `{ok:false,code,msgKey}`）、`auth`（token → users 表）、`project`（字段白名单投影）、`cat-store`（photos 写锁）、`bootstrap`（集合/config 初始化）。
- `cloudfunctions/api/tests/`：`node:test` + `tests/fake-db.js` 内存数据库，覆盖 handler 逻辑；不需要 `wx-server-sdk`，不要为了跑测试去 `npm install`（`ai-http` 因部署需要已装 node_modules，测试本身不依赖网络）。
- `cloudfunctions/ai-http/`：HTTP 云函数（SSE）。退出聊天页不自动 stop，服务端继续生成并保存，回来用 `generating` 轮询结果。注销会在 `ai_usage` 写 3 分钟 tombstone 阻断在途写入；配额先原子 inc 再判定/回滚，租约用 CAS + `maxActiveStreamsPerUser`，心跳续租；重试走 `retryOf` 复用原 user 消息。`index.js` 路由/鉴权/会话接口；`agent.js` Agent 循环；`tools.js` 只读工具；`data.js` AI 白名单投影/品种副本；`prompt.js` 系统提示；`store.js` 会话/限流/租约/缓存；`compress.js` 上下文压缩；`llm.js` OpenAI 兼容流式适配器；`search.js` 搜索适配器；`guard.js` 流式输出守卫。AI 只读、不写业务集合，只写 `ai_*`。
- `cloudfunctions/ai-http/tests/eval/`：评测数据集生成（核心 `gen-core.js`/`build-fixture.js`/`gen-cases.js`，规模 `gen-scale.js`/`build-scale-fixture.js`/`gen-scale-cases.js`）、运行时批量执行（`runtime-run-batch-sse.js`）、判分（`score.js`）；结果报告写 `docs/demo/ai-eval-*.md`。
- `scripts/`：`check-i18n.js`、`check-breeds.js`、`check-tags.js`、`gen-assets.py`。
- `docs/`：`docs/PRD-v2.md` 是需求契约；`docs/demo/acceptance.md` 是验收记录与截图证据；改动功能后同步对应文档。

数据流：页面 → `callApi(action, payload)`（带 token）→ 云函数按 `ACTIONS` 做鉴权 → handler 读写云数据库 → 经 `lib/project.js` 投影后返回；错误一律以 `{ok:false, code, msgKey}` 返回，客户端按 msgKey 翻译。

## 硬性约定

- **文案必须 i18n**：所有用户可见文案用 `t('key')`，并同时写进 `miniprogram/i18n/zh-Hans.js`（源语言）与 `miniprogram/i18n/en.js`；`check-i18n.js` 会查两边 key 对齐、占位符一致、代码引用存在。不要硬编码中文。
- **服务端投影**：返回给客户端的猫/用户数据必须走 `lib/project.js` 白名单；不要在 handler 里直接返回数据库原始文档（`location`、`rejectReason`、`photos[].uploaderId` 等有可见性规则）。
- **性格标签四处同步**：加/删/改标签必须同时动 `miniprogram/utils/tags.js` 的 `TAG_DEFS` 与 `MAX_TAGS`、`cloudfunctions/api/lib/seed-data.js` 的 `TAG_KEYS`、`cloudfunctions/api/lib/cat-edit.js` 的 `MAX_TAGS`、两份 i18n 的 `tag.<key>`；改完跑 `node scripts/check-tags.js`。原 5 个 key（gentle/nervous/friendly/shy/foodie）不得改名或删除，否则老猫显示原始 key、重新提交被判非法。
- **冗余计数必须与明细同生命周期**：`likeTotal`/`favoriteTotal` 必须等于明细表真实行之和；种子数据不得预置虚假计数；点赞/收藏两笔写失败要回滚明细；删猫/注销要级联清理明细；改动后用 owner-only `reconcileLikes`/`reconcileFavorites` 对账（幂等、并发安全）。
- **云文件删除必须走 `lib/cloud-files.js` 的 `deleteCloudFiles(db, cloud, fileIds)`**：删除前会扫描 `cats.photos[].fileId`，仍被引用的文件一律跳过（fail-closed）；不要直接调 `cloud.deleteFile`，否则会重新打开「可删他人照片文件」的漏洞。
- **照片数组并发安全**：所有改 `cats.photos` 的写路径必须用 `lib/cat-store.js`（`appendPhoto` 原子 push 或 `mutateCat` 乐观锁 + `photosVersion`）；禁止「读整段 photos → 改 → 整段写回」，这曾导致「一次上传 9 张只落库 8 张」。
- **错误形态**：云函数抛 `new ApiError(code, msgKey)`，msgKey 必须在 i18n 里存在；不要把原始异常 message 返回给客户端。
- **CommonJS**：`require` / `module.exports`，前后端一致；不要引入 ESM、TypeScript 或新的构建链。
- **页面入口**：自定义导航统一用 `components/nav-bar`；未登录时「我的」页标题为「登录」并收起 tabBar、登录页无返回箭头/无 tabBar（`utils/access.js` + `utils/tabbar.js` 的 `syncTabBarVisibility`），改认证流程不要破坏这套入口控制。nav-bar 是 `position: fixed`（组件内 `.nav-spacer` 占位），返回键/标题不随页面滚动消失；二级页需要返回键时传 `show-back`，`back-url` 指定 navigateBack 失败（如深链首屏）时的兜底页（AI 聊天页传 `/pages/ai/index`）。
- **风格**：沿用现有代码——2 空格缩进、分号、单引号、中文注释；仓库没有 ESLint / Prettier / TS 配置，不要新增，也不要顺手全量格式化。
- 数据库 7 个业务集合（`users`/`cats`/`cat_likes`/`cat_favorites`/`cat_relations`/`comments`/`config`）客户端权限均为「所有用户不可读写」，读写只走云函数；角色 `user < admin < owner`。AI 新增 5 个集合（`ai_config`/`ai_sessions`/`ai_messages`/`ai_cache`/`ai_usage`），同样仅云函数/控制台可访问；`ai_config` 明文存 key，客户端无任何读写入口。
- **AI 只读与隐私不变式**：AI 工具没有任何写操作；`location`、用户信息、他人收藏/点赞、提交审核数据、照片文件/上传者一律不进 prompt。所有工具输出必须经 `ai-http/data.js` 二次白名单重建，`api` 原始返回值不得直接进 prompt。
- 底部 tabBar 是 **4 个**：首页/数据/AI/我的；未登录（主动退出或无效 token）时 AI/数据 tab 会 `reLaunch` 登录页，登录页隐藏 tabBar（`utils/auth-guard.js`）。
- 新增功能同步更新：`docs/PRD-v2.md`（版本/验收条目）与 `docs/demo/acceptance.md`（验证结果 + 截图放 `docs/demo/`）。

## 环境与坑

- AppID `wxb673807e038d01e3`；基础库 3.18.0。环境选择在 `miniprogram/utils/env.js`：**开发版（envVersion=develop，含 DevTools 模拟器/真机调试/预览）→ `bupt-cat-ai-dev-d2flxvj1f4f2c53d`**；体验版/正式版 → 生产 `cloud1-d1gyl87gyfa4f8a64`。因此开发版会连新环境（seed 测试数据），不要误以为生产数据丢了。
- 开发环境 owner 使用账号密码登录（用户名 `tony0805`，密码不入库文档）；不要给 owner 写占位 openid（如 `dev-owner-openid`），否则「我的」会误显示已绑定微信。owner 可绑定真实微信：绑定后微信登录进 owner，未绑定时微信登录会创建普通账号（正常逻辑）。
- 云函数 `api` 超时已是 20s（2026-11-18 实测 `queryFunctions action=getFunctionDetail` → `Timeout: 20`）；批量审核/上传冷启动仍可能超时。再调超时不必去控制台，用 CloudBase MCP 的 `manageFunctions action=updateFunctionConfig`。
- 两条云操作通道：`wechatide`（开发者工具内，云写入会弹确认框）与 **CloudBase MCP**（`mcp__cloudbase__*`，来自 `@cloudbase/dsh-plugin`，2026-11-18 装好；直连云 API，不经过开发者工具、无人工点击；设备码登录已持久化；`auth action=set_env` 按任务切环境，2026-11-19 AI 联调绑定 `bupt-cat-ai-dev-d2flxvj1f4f2c53d`）。部署/改函数配置/集合与存储权限/库读写走 MCP；编译、预览、上传体验版仍走 `wechatide`。
- **云存储权限必须保持「所有用户可读，仅创建者可写」**。MCP 实测：`queryPermissions action=getResourcePermission resourceType=storage resourceId=636c-cloud1-d1gyl87gyfa4f8a64-1533927872` → `aclTag=READONLY` 为正确（`PRIVATE` 即被收紧）。若改成「仅创建者可读写」，非上传者微信用户 `wx.cloud.getTempFileURL` 全部失败，所有照片/头像会静默回退灰猫占位图（2026-11-18 体验版事故根因，客户端不报错，极难排查）。裸 URL 验证：`https://<env>.<bucket>.tcb.qcloud.la/<cloudPath>` 应返回 200，403 即被收紧。
- 云函数日志已可用：两个环境（`cloud1` / `bupt-cat-ai-dev`）均已开通日志服务（CLS，按量计费，保留 7 天），只采集开通之后的日志、不回溯历史；新日志入库约 2–3 分钟延迟。查日志：`queryFunctions action=listFunctionLogs functionName=api|ai-http`（可传 `startTime`/`endTime`，跨度 ≤1 天）；跨服务检索：`queryLogs action=searchLogs`。2026-11-18 实测 `api` 一次 ping：`count=5`，含 START/Response/END 与 `statusCode=200`。
- AI 评测：`node cloudfunctions/ai-http/tests/eval/build-fixture.js` 从 `/tmp/*-read.txt` 重建 fixture；`gen-cases.js` 生成用例；运行时批量脚本在模拟器里跑（见 `docs/ai/03-evaluation.md`）；判分 `node cloudfunctions/ai-http/tests/eval/score.js <runId>`。评测会临时调高 `ai_config.limits`，跑完必须恢复并记录。
- suite400 评测（2026-11-19 新增）：`gen-suite400.js` 生成 400 条 fixture/用例/覆盖矩阵；`run-suite400.js --run-id=<id> --splits=dev,val --batch-size=10 --concurrency=1` 跑批（**必须串行**，并发会触发 SSE 超时）；`score.js <runId> cases.suite400.json fixtures/suite400.v1.json --split=val --baseline=<runId>` 判分；`retry-suite400.js` 只重跑基础设施失败。测试集冻结后只跑一次；`concurrency>1` 的延迟指标不可用。
- 部署前如已有 pending 的部署任务，先 `polling_task_result` 查旧 taskId，不要直接重发。
- 生产 HTTP 能力已于 2026-11-19 通过临时探针验证（HTTP/Nodejs20.19/60s/公网/SSE）；探针函数与路由已删除，生产业务函数/数据库未改。
- 生产已整合（2026-11-19）：api 已更新、ai-http 已部署、5 个 AI 空集合与 ai_config 已建；旧业务数据未迁移。体验版 **1.0.10 已上传**（2026-11-19，日限额误报修复；1.0.9 为后台继续生成修复）；体验版/正式版走生产，预览/真机调试仍走开发环境。跨设备草稿只同步 `draftAt` 布尔/时间标记，不存正文。
- 参考来源只做复制：`web-view` 业务域名需要域名所有者放校验文件，AI 搜索结果域名不可控，无法保证真机可打开；不要改回自动外跳。
- 真机预览 / 体验版：URL 校验开关只在开发者工具和真机调试生效；**上传体验版必须先征得 owner 明确同意**。
- **真实云环境数据红线**：只用自己的临时猫/临时照片做端到端测试，结束后清理；不要跑 `reset` / `seed` 重建演示数据，不要删除用户提交或演示猫的照片。AI 评测数据必须带 `aiFixture` 标记、只写新环境、按标记清理，**绝不写生产**。
- `project.private.config.json` 与 `*.docx` 是机器本地/用户文件，已被 `.gitignore` 忽略，不要提交；`node_modules/`、`miniprogram_npm/` 也不要提交。
- 日期按 +08:00（Asia/Hong_Kong）理解「本月 / 今天」；统计的月界在 `lib/stats.js`。
- 图片资源是脚本生成的二进制，不要手工改；改图请改 `scripts/gen-assets.py`。

## 分支 / 提交 / PR

- 分支 `feat/<scope>` 或 `fix/<scope>`；Conventional Commits；一个 PR 只做一件事，不做顺手重构。
- PR 必须写「怎么验证的」：命令 + 真实输出，或截图 / console 证据；空写「已测试」视为未完成。
- 自审 + CI 通过后 squash 合并；认证、`location` 裁剪、审批流三类改动 owner 保留 Approve 权。
- `main` 已启用分支保护（2026-12-27）：必须走 PR（0 个必选 Approve，自审 + CI 通过后可自己 squash 合并）；`check` + `node16-syntax` 两个 CI 必须通过（strict，需基于最新 main）、对话全部 resolved；只允许线性历史（squash/rebase，禁止 merge commit），禁止 force push / 删除 main；管理员同样受约束。
- 合并后：后端改动需重新部署云函数，前端改动需在开发者工具重新编译/预览；自测至少跑云函数测试、`check-i18n`、相关 JS 语法。
