# 批次 B/C/D 部署与验证证据

> 云函数 `api`，环境 `cloud1-d1gyl87gyfa4f8a64`。每批次部署需在开发者工具人工点 1 次确认。

## 批次 B（seed / cats / comments）

**部署**：`cloud_fn_deploy` → pending → 人工确认 → `polling_task_result` → `status: success`

**运行时验证**（`automation_evaluate` 在模拟器执行 `wx.cloud.callFunction`）
```json
{
  "login": {"ok": true, "role": "owner", "claimed": false},
  "seed": {"cats": 10, "comments": 25, "placeholderFileId": "cloud://cloud1-d1gyl87gyfa4f8a64.../seed/cat-placeholder.png"},
  "listXitucheng": ["三花:12", "橘座:12", "小灰:7", "大白:5", "煤球:3"],
  "memorial": ["阿黑", "老黄"],
  "detail": {"name": "三花", "hasLocation": true, "photos": 1, "uploaderId": true},
  "like": {"count": 1, "likeTotal": 13},
  "comment": {"nickname": "铲屎官_8663", "canDelete": true},
  "commentCount": 3,
  "anonHasLocation": false
}
```
判据：按赞数降序（含 12/12 并列）、纪念墙 2 只、**匿名调用拿不到 `location`**、点赞与评论计数正确、评论昵称为快照。

## 批次 C（提交 / 审批 / aiAsk）

```json
{
  "invalidName": {"ok": false, "code": "VALIDATION"},
  "submit": {"status": "pending", "hasLocation": false, "likeTotal": 0},
  "pendingNewCount": 1,
  "approve": {"approved": true, "merged": false},
  "afterApprove": {"status": "approved", "hasLocation": false},
  "foreignEdit": {"ok": false, "code": "FORBIDDEN"}
}
```
判据：客户端伪造 `location` / `likeTotal` 被丢弃；提交进 `pending`；审批后变 `approved`；改别人的猫 → `FORBIDDEN`。

## 批次 D（修复 isAdmin 参数类型）

- 缺陷：`isAdmin(user.role)` 应为 `isAdmin(user)` —— 导致管理员审批/编辑/删猫/禁言全部被拒（普通用户编辑也走错分支）。
- 修复：4 处调用点 + 补充 handler 单测（`tests/cats-admin.test.js`、`tests/comments-handler.test.js`）。
- 单测：`node --test tests/*.test.js` → **全绿**。

## 已知延后

- 集合权限「所有用户不可读写」+ 索引：控制台手点，Task 10 一次性做（见 plan ruling）。
- 真机验证：Task 10 彩排扫码。
