# 05 · M0 HTTP 云函数可行性实测报告

> 状态：**已完成（M0 部分通过；2026-11-19 补：HTTP 函数可由 MCP 创建、DB 写通过）**｜日期：2026-11-18/19｜执行环境：**仅 AI 开发环境**
> 环境 ID：`bupt-cat-ai-dev-d2flxvj1f4f2c53d`（未触碰生产 `cloud1-d1gyl87gyfa4f8a64`，未改仓库代码）
> 关联：[架构](02-architecture.md) / [评测](03-evaluation.md) / [开发计划](04-development-plan.md)

## 1. 目的与范围

验证 `docs/ai/02-architecture.md` 里最关键的假设：**微信小程序能否用 HTTP 云函数 + `wx.cloud.callHTTPFunction` 做真流式 AI 对话**，以及函数内能否鉴权/读配置/访问云资源。

范围只包含这次可行性测试：新建 2 个测试函数、部署测试代码、在模拟器发测试请求；**不做业务代码、不写生产、不改仓库、不建正式集合**。

## 2. 环境与测试对象

| 项 | 值 |
|---|---|
| 小程序 AppID | `wxb673807e038d01e3` |
| 测试云环境 | `bupt-cat-ai-dev-d2flxvj1f4f2c53d`（owner 已购买创建的 AI 开发环境） |
| 测试函数 1 | `ai-http-spike`（`cloud_fn_deploy` 自动创建的**普通云函数**） |
| 测试函数 2 | `ai-http-spike-http`（owner 在控制台手动创建的 **HTTP 云函数**） |
| HTTP 函数运行时 | 控制台显示 **Nodejs20.19**；函数内 `process.version` 实测 `v20.19.3` |
| HTTP 函数超时 | 初始默认 3s；测试中在控制台改为 **20s**（`cloud_fn_info` 复核为 20） |
| 客户端 | 微信开发者工具模拟器，基础库 **3.18.0**，`platform=devtools` |
| 测试代码 | `/tmp/ai-http-spike-http`（测试后已删除，未进仓库） |

## 3. 测试方法

1. 用 `cloud_fn_deploy` 部署一个包含 `index.js` + `scf_bootstrap` + `package.json` 的最小 HTTP Server（监听 9000）到新环境；
2. 发现部署工具**只能创建普通云函数**，HTTP 函数类型必须控制台手动创建；owner 创建 `ai-http-spike-http` 后再次部署代码；
3. 在模拟器用 `wx.cloud.callHTTPFunction`（`config.env` 指新环境）分别测试：
   - `/ping`：非流式响应；
   - `/sse`：5 秒 SSE，每 500ms 一条；
   - `/long`：20 块 SSE（约 10 秒），用于测超时；
   - `/db`：HTTP 函数内用 `wx-server-sdk` 读云数据库；
   - `/callfn`：HTTP 函数内调 `cloud.callFunction`（目标函数无 `exports.main`，验证凭证/网络链路）；
   - `/headers`：回显请求头 key、是否带 `x-wx-openid`/`x-wx-appid`/`x-wx-env`，method/url；
   - `/context`：HTTP 函数内 `cloud.getWXContext()` 是否可用；
   - POST + `data` + 自定义 `Authorization`/`X-Custom` 头；
4. 记录 chunk 时间戳、首块延迟、末尾 `done`、函数超时后的行为、客户端是否有 abort。

## 4. 结果汇总

| # | 测试项 | 结果 | 关键证据 |
|---|---|---|---|
| 1 | 控制台创建 HTTP 云函数 | ✅ 可以 | 函数 `ai-http-spike-http` 状态 Active |
| 2 | `cloud_fn_deploy` 创建 HTTP 函数 | ❌ 不行 | 新函数按普通云函数创建；`callFunction` 报 handler not found，`callHTTPFunction` 报 400 |
| 3 | 代码部署到已有 HTTP 函数 | ✅ 成功 | 3 files / 1.6KB；首次遇 `Creating/Updating` 稍后重试成功 |
| 4 | `/ping` 非流式 | ✅ 200 | 930ms，返回 `{ok:true,node:"v20.19.3"}` |
| 5 | `/sse` 真流式 | ✅ 200 | 6 chunks；首块 178ms；间隔约 500ms；2.6s 收到 done |
| 6 | `/long` + 函数超时默认 3s | ⚠️ 静默截断 | 8 chunks、约 4.1s 结束，**客户端回调是 success**，没有 error |
| 7 | `/long` + 函数超时 20s | ✅ 完整 | 21 chunks；首块 1.4s；最后 11.6s；收到 done；status 200 |
| 8 | `callHTTPFunction` 的 `timeout` 参数 | ⚠️ 未见生效 | 显式传 1500ms 时长流仍跑到约 4.1s（随后受函数 3s 超时影响），不是 1.5s |
| 9 | 客户端 abort | ❌ 不存在 | `callHTTPFunction` 返回 `undefined`，没有 task/abort 对象 |
| 10 | 请求头/身份 | ✅ 有注入 | `x-wx-openid`/`x-wx-appid`/`x-wx-env` 存在；自定义 `Authorization`、`X-Custom` 头可传到函数 |
| 11 | `getWXContext()` | ⚠️ 为空 | HTTP 函数内返回 `{hasOpenid:false, hasAppid:false, env:null}`；不能用它取 openid |
| 12 | POST + data + 自定义头 | ✅ 可用 | method=POST，`Authorization`/`X-Custom` 均转发到函数 |
| 13 | HTTP 函数内读云数据库 | ✅ 成功 | `wx-server-sdk` 读 `sys_user` 返回 count=1，2.2s |
| 14 | HTTP 函数内 `cloud.callFunction` | ✅ 凭证可用 | 调 `ai-http-spike` 返回 handler not found（目标代码没有 exports.main），不是鉴权失败 |
| 15 | 跨环境调用 | ✅ 可用 | 客户端 `config.env` 指新环境成功；`callHTTPFunction` 存在 |
| 16 | `wx.canIUse('cloud.callHTTPFunction')` | ⚠️ false | API `typeof` 为 function，但 canIUse 返回 false（不能作为判断依据） |

补充事实：HTTP 函数请求头里还能看到 `x-scf-secret-id` / `x-scf-secret-key`（平台注入的临时凭证），这解释了 DB/callFunction 为什么可用；这些头**不得记录/回传客户端**。

## 5. 可行性结论

**结论：可行（开发环境已验证）。** 架构里“HTTP 云函数 + `callHTTPFunction` SSE 真流式”的路线可以用；但必须接受以下 6 条约束：

1. **创建方式**：HTTP 云函数只能在云开发控制台创建；`cloud_fn_deploy` 只负责部署代码，不能创建 HTTP 类型（会创建普通函数）。
2. **超时必须调大**：默认 3s 会把长回答静默截断（客户端仍 success）；正式环境必须设置 ≥ 预期最长回答（建议 20–60s，以控制台可选项为准）。
3. **客户端无 abort**：`callHTTPFunction` 没有 abort/task 对象；停止生成必须走服务端 stop 接口 + 客户端不再渲染。
4. **不要用 `timeout` 参数/`canIUse`**：`timeout` 实测不生效；`canIUse` 返回 false 但 API 实际存在，用 `typeof wx.cloud.callHTTPFunction === 'function'` 判断。
5. **openid 从 header 取**：HTTP 函数里 `getWXContext()` 为空；用 `x-wx-openid` 请求头（平台注入）做身份校验；同时保留服务端 token/自定义头方案。
6. **运行时是 Node20.19**：HTTP 函数不是现有 `api` 的 Node16.13；`wx-server-sdk` 2.4 可用，但代码/依赖要按 Node20 验证，不能假设 Node16。

## 6. 对架构与计划的影响

- [02-architecture.md](02-architecture.md) 的 §3.1/§14.1/§15 已按实测结果更新（runNode20、header 身份、超时 20s、无 abort、创建方式）。
- [04-development-plan.md](04-development-plan.md) 的 M0 门禁从“待验证”改为“**部分通过**”：S1/S2/S3/S5/S6/S9/S10 基本验证；剩余待验证项：
  1. **HTTP 函数内写数据库**（读已通过；写用同一 SDK 权限，需补一次测试）；
  2. **生产环境**是否支持/允许 HTTP 云函数（只读确认，不在生产创建）；
  3. 超过 20s 的长回答、函数超时上限与控制台可设置范围；
  4. 服务端 stop 接口与“已输出部分保存”的联调；
  5. 并发/限流/计费（按控制台账单核对）。
- 评测方案可以按 SSE 模式推进；E10/E11/E12 的指标在开发环境已有初步基线（首块 0.18–1.4s、11.6s 完整长流），但正式基线需在开发环境用真实模型跑。

## 7. 清理与环境状态

- 本地测试目录 `/tmp/ai-http-spike`、`/tmp/ai-http-spike-http` 已删除；
- 新环境测试函数 **`ai-http-spike`（普通）** 与 **`ai-http-spike-http`（HTTP）** 已删除（2026-11-18 只读复核：函数列表 0 个）；
- 未创建任何业务集合/文档；新环境原有的 `relation_data_depart`/`sys_department`/`sys_user` 默认集合未改动；生产环境零改动；仓库零改动（`git status` 仅 `docs/ai/`）。
- 清理后请用只读 `cloud_fn_list` 复核：新环境函数列表应为空。
- 后续 M0 正式收尾时，建议重新创建一个正式的 HTTP 函数（不要复用 spike 名称），并在控制台配置超时/环境变量后再部署 `ai-http`。
