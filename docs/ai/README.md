# AI 功能方案文档（草案）

> 状态：**已实现并完成开发环境评测**（2026-11-19；代码见 `cloudfunctions/ai-http` 与 `miniprogram/pages/ai*`；开发环境 `bupt-cat-ai-dev-d2flxvj1f4f2c53d`；生产已整合代码与空 AI 基础设施（旧业务数据未迁移），未上传新体验版，待 owner 真机验收）
> 版本：v1.0　日期：2026-11-19　修订：实现完成 + 核心评测执行；MCP 可直接创建 HTTP 函数、DB 读写通过、DeepSeek flash + 智谱搜索、70 条核心评测集　适用：BUPT 校园猫 v2.14.0 基线（`main` 31890e0 + 本轮改动）

本目录是 AI 功能的需求、架构、评测与开发计划草案。审阅通过并收到 owner 明确指令「开始开发」后，才按 [`04-development-plan.md`](04-development-plan.md) 执行；在此之前不改代码、不部署、不上传体验版。

## 文档清单

| 文档 | 内容 | 主要读者 |
|---|---|---|
| [`01-requirements.md`](01-requirements.md) | AI 功能需求、数据边界、非目标、降级方案、验收清单 | owner / 开发 |
| [`02-architecture.md`](02-architecture.md) | 总体架构、双云函数、配置/密钥、工具、Agent、SSE、会话与压缩、安全、生产整合 | owner / 开发 |
| [`03-evaluation.md`](03-evaluation.md) | agent 评测集、两层评测数据（核心集/规模集）、指标与门槛、三层测试、流式/压缩/会话专项、对照组、报告格式 | owner / 开发 |
| [`04-development-plan.md`](04-development-plan.md) | 里程碑、测试门禁、文档更新、发布/回滚、风险登记 | owner / 开发 |
| [`05-m0-feasibility-report.md`](05-m0-feasibility-report.md) | M0 HTTP 云函数可行性实测：环境、方法、结果、结论、剩余待验证项与清理 | owner / 开发 |
| [`06-implementation-log.md`](06-implementation-log.md) | 本轮实现/验证状态、待办与清理清单（便于交接） | 开发 |

## 已确认的关键决策（2026-11-18 讨论）

| # | 决策 |
|---|---|
| 1 | 只做一个 AI 对话界面；支持**多会话**（新建=全新上下文、可删除）、每条提问/回复可复制、**真流式输出**、手动+自动上下文压缩 |
| 2 | AI **只读**；数据只限猫域公开数据（两校区+纪念墙）、数据页统计、评论内容（**不带昵称**）、照片统计（数量/拍摄月/上传月，不含照片本体）、本人的收藏与点赞；**不含**提交/审核/用户信息/他人互动/location/照片文件 |
| 3 | 即使 owner/admin 提问，AI 也永远拿 public 视图（不含 `location`） |
| 4 | 模型只接 API（不做本地部署模型）；模型与联网搜索都做成**配置驱动的适配器** |
| 5 | 配置与 API key 放云端单文档（`ai_config` 集合），由开发者在云开发控制台修改，**不发新体验版即生效**；不加密（明文，集合权限关闭、日志脱敏）；app 内无任何修改入口（用户/管理员/owner 均无） |
| 6 | 会话与消息**存服务端**（`ai_sessions` / `ai_messages`），换设备可同步；删除会话=硬删除 |
| 7 | 客户端入口：**第 4 个 tab「AI」**（首页 / 数据 / AI / 我的）；AI 为**常开功能**（无关闭开关）；**未登录时整个 tabBar 隐藏，AI 不可访问** |
| 8 | 流式路线：**HTTP 云函数 + `wx.cloud.callHTTPFunction` SSE**（基础库 3.18.0 满足 ≥3.15.1 要求）；先做 spike，失败则降级为伪流式（客户端打字机） |
| 9 | 演示策略：2026-11-19 演示默认用现有体验版 1.0.7；**不阉割功能**，只有完整功能在演示前完成并验证通过才考虑展示 |
| 10 | 生产整合：新环境开发测试完成后，以**新增 HTTP 云函数 + 新增集合 + 新体验版**的方式整合；现有 7 个集合数据与存储权限不动；**`api` 仅做一次极小变更（deleteAccount 级联清理 `ai_*`，R8）**，需单独批准；其他 `api` 代码不动；每一步逐次征求 owner 同意 |
| 11 | AI 常开：**只移除前端开关与客户端读取**（用户管理页 AI 开关行、`config.ai` i18n key）；服务端 `config/app.aiEnabled` 历史字段保留兼容（不删 api 代码、不迁移），PRD 标注为历史字段；不新增 `AI_DISABLED` |
| 12 | 评测数据两层：核心确定性集（`seed` 10 只 + 10–15 只边界猫 + A/B 互动，用于每次回归）与规模集（新环境生成 30–40 只带 `aiFixture` 标记的合成猫，覆盖 ≥30 个品种；40 品种目录由静态目录/L1 fixture 覆盖）；**不复制生产数据**，生成/清理仅在新环境；规模集单独运行窗口（seed+scale） |

## 审查修订记录（v0.4，两轮独立审查后）

- 修正「生产整合 api 零改动」与「删除 aiEnabled/错误码」的矛盾：确认 **api 运行行为不改**，只保留一次极小变更（R8 注销级联），前端只移除开关/读取；错误码不进 api `respond.js`。
- 把 HTTP 云函数能力（创建、`scf_bootstrap`、鉴权/凭证、`callHTTPFunction` 超时/abort、SSE）列为 **M0 架构可行性门禁**；任一不通过必须停止并重新评审需求，不自动降级。
- 评测指标更名为 E1–E18（避免与里程碑 M0–M6 冲突）；补齐限流与 70 条评测的配额方案、seed 时间漂移、core/scale 隔离、A/B 互动清理。
- 排期重算为 11 个相对日（目标 11/30 交付）；11/19 演示默认不含 AI；补充隐私/合规风险（第三方数据共享、AI 生成标识、公开发布需备案）。

## M0 可行性结论（2026-11-18 实测）

- **可行**：HTTP 云函数 + `wx.cloud.callHTTPFunction` 做真 SSE 流式通过开发环境实测（5s/11.6s 流、chunk 正常、Node v20.19.3）。
- **重要约束**：函数默认超时 3s 会**静默截断**长回答，正式函数设 60s；客户端**没有 abort**，停止生成必须走服务端 stop；`timeout` 参数不可靠、`canIUse` 返回 false 但 API 存在；openid 用 `x-wx-openid` header（`getWXContext` 为空）；函数运行时是 **Node20.19**。**2026-11-19 补充：CloudBase MCP `manageFunctions(action=createFunction, func.type=HTTP)` 可直接创建 HTTP 函数（无需控制台）。**
- 完整证据和剩余待验证项见 [05-m0-feasibility-report.md](05-m0-feasibility-report.md)。

## 审阅时建议重点确认

1. 错误码契约变更（新增 `AI_RATE_LIMIT` / `AI_QUOTA` / `AI_UNAVAILABLE`；**不新增** `AI_DISABLED`（仓库本来没有），见 02 §12）；
2. 注销账号时 AI 会话级联删除的方案（见 04 风险 R8，涉及一次极小的 `api` 加法式改动或清理任务，需 owner 决定）；
3. 模型与搜索供应商、key 的到位时间（开发前置条件，见 04 §2）；
4. 生产整合与体验版发布的时间窗（每次部署/上传仍需单独批准）。

## 审阅后的下一步

- 若文档需要修改：按 owner 意见修订后再审；
- 若文档通过：owner 明确说「开始开发」后，先做 M0（新环境部署 + HTTP 云函数流式 spike），再按里程碑推进。
