# 贡献规范（BUPT 校园猫）

3 天冲刺项目，规范只保留能救命的部分。

## 分支

- `main` 已启用分支保护（2026-12-27）：只接受 PR；`check`、`node16-syntax` 两个 CI 全绿且对话全部 resolved 后才能 squash 合并；禁止 force push / 删除 main。管理员同样受约束。
- 功能：`feat/<scope>`，例如 `feat/list-page`、`feat/auth`
- 修复：`fix/<scope>`

## Commit 信息

Conventional Commits：`feat(api): 增加 listCats 的校区过滤`

## PR 规则

1. **一个 PR 只做一件事**：一个能演示的纵向切片，不做"顺便重构"。
2. **必须写「怎么验证的」**：命令 + 真实输出，或截图/console 截图。
   空写"已测试"的 PR 视为未完成，直接打回。
3. 自审通过后由 agent 合并。以下 3 类必须 owner 点 Approve：
   - 认证（登录 / 注册 / 绑定 / token）
   - `location` 服务端裁剪
   - 审批流（`pendingEdit` / `approve` / `reject`）
4. **`main` 受保护**：不再允许直接提交；所有改动走 PR（0 个必选 Approve，自审 + CI 通过即可 squash 合并）。

## 验收标准

唯一验收标准是设计文档里的 **9 步演示脚本**（`docs/superpowers/specs/`）。
能走完 9 步 = 可演示；走不完 = 没做完。

## 云开发注意事项

- 云数据库/云存储的写操作会在开发者工具弹出确认，需要人工点。
- CI 跑 JS 语法检查、i18n/品种/标签一致性和云函数单测；云函数部署、小程序编译、真机预览仍必须在本地完成。
