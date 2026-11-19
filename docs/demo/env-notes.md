# 环境事实记录（Task 0）

生成时间：2026-11-17 01:40 (+08)

## 工具与登录

- `check_wechatide_status`：`loginExpired: false`，`versionRelation: equal`，skill `0.3.11`，登录用户 `JoyLeLe`（openid `o6zAJs5mg2CEOChsxibDjSsZGGEg`）。
- `cliTokenRequired: false` → CLI 调用不需要 token。
- `mcpTokenRequired: true` → 仅 MCP / Inspector 路径需要 MCP Token，本项目不走。

## 云环境

- 环境由 `miniprogram/utils/env.js` 按 `envVersion` 选择：开发版/预览→`bupt-cat-ai-dev-d2flxvj1f4f2c53d`，体验版/正式版→`cloud1-d1gyl87gyfa4f8a64`；不要改 `app.js`。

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

## 云存储权限（2026-11-18 照片加载失败事故）

- 要求：云开发控制台 → 存储 → 权限设置 = **「所有用户可读，仅创建者可写」**。
- 事故：2026-11-18 体验版 1.0.7 组员扫码后所有照片/头像显示灰猫占位图。根因是当时存储权限为 **「仅创建者可读写」**：云存储 `cats/` 101 个照片、`avatars/` 4 个头像的 `Owner.ID` 全是 owner 微信（`1533927872`），只有 owner 本人能换到 URL；其他微信用户 `wx.cloud.getTempFileURL` 按文件失败，客户端静默回退占位图，页面无报错。
- 判定命令（无需任何登录态，公有读应 200，403 = 权限不对）：

  ```bash
  curl -s -o /dev/null -w 'HTTP %{http_code}\n' \
    "https://636c-cloud1-d1gyl87gyfa4f8a64-1533927872.tcb.qcloud.la/cats/<catId>/<file>.jpg"
  ```
- 修复：改成「所有用户可读，仅创建者可写」即时生效，**不需要重新上传体验版**；客户端 `wx.cloud.uploadFile` 上传自己的文件仍可用（仅创建者可写）。
