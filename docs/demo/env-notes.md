# 环境事实记录（Task 0）

生成时间：2026-11-17 01:40 (+08)

## 工具与登录

- `check_wechatide_status`：`loginExpired: false`，`versionRelation: equal`，skill `0.3.11`，登录用户 `JoyLeLe`（openid `o6zAJs5mg2CEOChsxibDjSsZGGEg`）。
- `cliTokenRequired: false` → CLI 调用不需要 token。
- `mcpTokenRequired: true` → 仅 MCP / Inspector 路径需要 MCP Token，本项目不走。

## 云环境

- `cloud_env_list --appid wxb673807e038d01e3` → `["cloud1-d1gyl87gyfa4f8a64"]`，与 `miniprogram/app.js` 里写死的 env 一致。

## 项目窗口与模拟器

- `open_project_window` → `success: true`，`type: reuse`，`winId: s0`。
- 模拟器能渲染 quickstart 模板页（"快速了解云开发"），截图：`docs/demo/task0-template.jpg`。

## 部署确认行为（决定后续是否需人守着）

- `cloud_fn_deploy`（对 `quickstartFunctions` 试部署）返回：
  `{"status": "pending", "taskId": "confirmation_cloud_fn_deploy_...", "taskType": "confirmation_cloud_fn_deploy", "message": "Waiting for user confirmation."}`
- 人工点确认后 `polling_task_result` → `status: success`、`detail: execution_success`；本次函数代码上传失败：`FailedOperation.UpdateFunctionCode` /「当前函数处于Creating状态，无法进行此操作，请稍后重试」。属环境刚开通、函数仍处 `Creating` 状态所致，**不影响结论**，后续部署重试即可。
- **结论**：云函数部署必须在开发者工具内人工点确认，无法无人值守。
- 应对：按计划「部署与人工确认策略」批量部署 —— 批次 A/B/C(/D) 共 3–4 次人工确认，集中在两个清醒时间窗。
- 开发者工具原生 `cli` **未使用**：不是本 skill 的工具入口（skill 安装诊断要求勿用 `cli`/`cli.bat`/`wechatidecli` 冒充入口）。

## 演示账号规划

- A：微信登录 → 首个登录者自动成为 `owner`（`config/app.ownerClaimed` 从 `false` 翻成 `true`）。
- B：账号密码注册 → 普通 `user`。
- **顺序要求：必须先登 A 再登 B**，否则 B 会抢走 owner。
