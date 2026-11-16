# BUPT 校园猫 · 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付一个可演示的微信小程序 v1：两个校区猫列表、搜索排序、详情、点赞、评论、提交审批、多用户传图、管理员权限、纪念墙、中英双语。

**Architecture:** 原生小程序前端，单一云函数 `api` 用 `action` 路由，数据落 5 个云集合（全部"所有用户不可读写"），图片走云存储。权限与字段裁剪全部在云函数内完成，前端只按 `code` 分支。

**Tech Stack:** 微信小程序基础库 3.18.0、Node.js 18 云函数（`wx-server-sdk`）、微信云开发数据库/存储、`node --test` 做纯逻辑单测。

**Spec:** `docs/superpowers/specs/2026-11-17-bupt-cat-design.md`（v1.7，已批准）

## Global Constraints

- AppID `wxb673807e038d01e3`；云环境 `cloud1-d1gyl87gyfa4f8a64`。
- 基础库 `3.18.0`；不引入任何第三方前端框架。
- 5 个集合（`users` `cats` `cat_likes` `comments` `config`）**全部**设为「所有用户不可读写」。
- `location` 只对 `admin` / `owner` 返回；非管理员返回体里不得出现 `location`、`pendingEdit`、`rejectReason`、`photos[].uploaderId`。
- 普通用户编辑时 `sex` 被剔除；`likeTotal` `status` `photos` `coverPhotoId` `deleted` `submittedBy` 永不接受客户端传入。
- 前端文案一律 `t(key)`；`zh-Hans` 为源语言，`en` 的 key 必须是 `zh-Hans` 的超集。
- 统一返回 `{ ok, data?, code?, msgKey?, message? }`；`message` 只进日志。
- 图片压缩到 ≤150KB；封面回退顺序：`coverPhotoId` → 最早 `approved` → 内置占位图。
- 错误码固定 7 个：`UNAUTHORIZED` `FORBIDDEN` `NOT_FOUND` `MUTED` `VALIDATION` `CONFLICT` `AI_NOT_CONFIGURED`。

## Review Focus

1. **客户端伪造字段**（普通用户提交时塞 `location` / `sex` / `likeTotal`）→ 必须被服务端白名单丢弃，且不报错。
2. **`location` 泄露**：`listCats` / `getCat` / AI 任一返回体给非管理员带出 `location` → 本项目最核心的设计点失效。
3. **封面照片被删**：`coverPhotoId` 指向已删除照片时，卡片必须回退到最早 `approved` 图，而不是空白。
4. **被禁言用户评论**：`mutedUntil > now` 必须返回 `MUTED` 且前端提示，不能静默失败。
5. **切语言后当前页不刷新**：必须靠 `refreshLang()` 立即重渲染，而不是等用户切页。

---

### Task 1: 云函数骨架与纯逻辑库

**Files:**
- Create: `cloudfunctions/api/index.js`
- Create: `cloudfunctions/api/package.json`
- Create: `cloudfunctions/api/lib/respond.js`
- Create: `cloudfunctions/api/lib/project.js`
- Test: `cloudfunctions/api/tests/respond.test.js`
- Test: `cloudfunctions/api/tests/project.test.js`

**Interfaces:**
- Produces: `ok(data) -> {ok:true,data}`, `fail(code, msgKey) -> {ok:false,code,msgKey}`
- Produces: `projectCat(cat, role) -> object`（非 admin 走白名单，admin/owner 额外带 `location`、`pendingEdit`、`rejectReason`）
- Produces: `pickWritable(role, action, payload) -> object`（按角色与 action 过滤字段）
- Produces: `index.js` 导出 `main(event, context)`，按 `event.action` 分发，未知 action 返回 `fail('VALIDATION','err.unknownAction')`

- [ ] **Step 1: 写失败测试 `tests/project.test.js`**

```js
const test = require('node:test');
const assert = require('node:assert');
const { projectCat, pickWritable } = require('../lib/project');

const cat = { _id:'c1', name:'橘座', campus:'xitucheng', location:'3号楼后', likeTotal:5,
  photos:[{photoId:'p1', fileId:'cloud://x', uploaderId:'u1', uploaderNickname:null, status:'approved'}] };

test('非管理员看不到 location 与 uploaderId', () => {
  const out = projectCat(cat, 'user');
  assert.equal('location' in out, false);
  assert.equal('uploaderId' in out.photos[0], false);
});
test('管理员能看到 location', () => {
  assert.equal(projectCat(cat, 'admin').location, '3号楼后');
});
test('普通用户提交时 location/sex/likeTotal 被丢弃', () => {
  const out = pickWritable('user', 'submitCat', { name:'a', location:'x', likeTotal:999, sex:'male', intro:'i' });
  assert.deepEqual(out, { name:'a', intro:'i', sex:'male' });
});
test('普通用户编辑时 sex 也被丢弃', () => {
  const out = pickWritable('user', 'updateCat', { name:'a', sex:'male', location:'x' });
  assert.deepEqual(out, { name:'a' });
});
test('管理员编辑可写 sex 与 location', () => {
  const out = pickWritable('admin', 'updateCat', { name:'a', sex:'male', location:'x', likeTotal:999 });
  assert.deepEqual(out, { name:'a', sex:'male', location:'x' });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd cloudfunctions/api && node --test tests/`
Expected: FAIL，`Cannot find module '../lib/project'`

- [ ] **Step 3: 实现 `lib/project.js`**

白名单常量：`PUBLIC_FIELDS`（`_id name campus birthYear birthMonth intro photos coverPhotoId sex isNeutered isAdopted isInCatStar personalityTags likeTotal status createdAt`）、`USER_WRITABLE`、`ADMIN_WRITABLE`。`projectCat` 对 `photos` 只保留 `status==='approved'` 且剔除 `uploaderId`。`pickWritable` 按 `action` 取并集再与 payload 求交。

- [ ] **Step 4: 写失败测试 `tests/respond.test.js`**，断言 `ok({a:1}).ok === true`、`fail('MUTED','err.muted')` 返回 `{ok:false,code:'MUTED',msgKey:'err.muted'}`。

- [ ] **Step 5: 实现 `lib/respond.js` 与 `index.js`**，`index.js` 里先只挂 `ping` 与 `getConfig`（`getConfig` 返回 `config/'app'` 文档，读不到给默认值）。

- [ ] **Step 6: 跑测试并部署**

Run: `cd cloudfunctions/api && node --test tests/`
Expected: 全部 PASS

Run: `wechatide -c DeepSeek cloud_fn_deploy --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --path cloudfunctions/api --remote-npm-install`
Expected: 部署成功（需在开发者工具确认）

- [ ] **Step 7: 建 5 个集合**（每个都要你在弹窗点确认）

`cloud_db_write_struct --action createCollection`，集合名 `users` `cats` `cat_likes` `comments` `config`；随后在云开发控制台把 5 个集合权限改为「所有用户不可读写」，并在 `config` 里插入 `{_id:'app', ownerClaimed:false, ownerOpenid:null, photoReviewRequired:false, aiEnabled:false}`。

索引按 spec §5.7 在控制台建；演示规模下**至少**建 `cats` 的 `campus+status+deleted` 复合索引，其余可后补。

- [ ] **Step 8: Commit**

```bash
git add cloudfunctions/api && git commit -m "feat(api): 云函数骨架 + 字段白名单与投影 + ping"
```

---

### Task 2: 双语骨架 + 自定义导航栏 + 列表页静态骨架

**Files:**
- Create: `miniprogram/i18n/zh-Hans.js`、`miniprogram/i18n/en.js`
- Create: `miniprogram/utils/i18n.js`、`miniprogram/utils/api.js`、`miniprogram/utils/errors.js`
- Create: `miniprogram/components/nav-bar/*`
- Create: `miniprogram/components/cat-card/*`
- Create: `scripts/check-i18n.js`
- Modify: `miniprogram/app.js`、`app.json`、`app.wxss`
- Modify: `.github/workflows/syntax-check.yml`（加 i18n 校验步骤）
- Modify: `miniprogram/pages/index/*`

**Interfaces:**
- Produces: `t(key, params) -> string`；`getLang()`；`setLang('zh-Hans'|'en')`；`refreshLang(page)`
- Produces: `callApi(action, payload) -> Promise<{ok,data,code,msgKey}>`（自动带 token，401 时清 token）
- Produces: `nav-bar` 组件属性 `titleKey`、`showBack`，事件 `langchange`
- Produces: `cat-card` 组件属性 `cat`，用于列表与纪念墙复用

- [ ] **Step 1: 写 `scripts/check-i18n.js`**：`Object.keys(en)` 必须包含全部 `Object.keys(zh)`，缺 key 时打印并 `process.exit(1)`。先造两份只有 3 个 key 的词典，跑 `node scripts/check-i18n.js`，故意删掉 en 一条，确认退出码为 1。

- [ ] **Step 2: 补全词典**（约 120 条）：`common.*` `tab.*` `list.*` `detail.*` `form.*` `audit.*` `me.*` `users.*` `err.*` `tag.*`（5 个性格标签）`sex.*`。`en` 与 `zh` 一一对应。

- [ ] **Step 3: 实现 `utils/i18n.js`**：`t()` 支持 `{n}` 插值；缺 key 时 `console.error` 并累加 `getApp().globalData.i18nMisses`；初始化语言：`storage.lang` → 系统语言。

- [ ] **Step 4: 实现 `components/nav-bar`**：`app.json` 设 `"navigationStyle":"custom"`；高度 `statusBarHeight + (menu.top - statusBarHeight)*2 + menu.height`；标题单行省略；`showBack` 时左侧返回；右侧语言胶囊（`中/EN`）排在微信胶囊左侧；点击调 `setLang` 并 `getCurrentPages().forEach(p => p.refreshLang && p.refreshLang())`。

- [ ] **Step 5: 列表页骨架**：`index` 页用 `nav-bar` + 校区 tab（西土城/沙河/纪念墙）+ 搜索框 + 排序切换 + `cat-card` 列表（先用写死的 3 条假数据），并在 `onLoad` 调 `callApi('ping')` 打印结果，证明云函数通。

- [ ] **Step 6: 验证**

模拟器打开列表页：标题/占位/按钮显示中文；点右上角切 EN，**当前页立即**变英文，不切页也生效；console 无 `[i18n] missing`。
Run: `node scripts/check-i18n.js` → 退出码 0。

- [ ] **Step 7: Commit**

```bash
git add miniprogram scripts .github && git commit -m "feat(ui): 双语骨架 + 自定义导航栏 + 列表页骨架"
```

---

### Task 3: 认证（微信静默登录 / 账号密码 / 绑定 / 退出）

**Files:**
- Create: `cloudfunctions/api/lib/auth.js`
- Create: `cloudfunctions/api/handlers/auth.js`
- Create: `miniprogram/pages/login/*`
- Create: `miniprogram/pages/me/*`
- Modify: `cloudfunctions/api/index.js`、`miniprogram/app.js`
- Test: `cloudfunctions/api/tests/auth.test.js`

**Interfaces:**
- Consumes: `respond.js`、`config` 集合
- Produces: `requireUser(db, token) -> user`（无效抛 `UNAUTHORIZED`）
- Produces: action `login` `logout` `register` `loginByPassword` `bindWechat` `setProfile` `getMe`
- Produces: `hashPassword(password, salt) -> hex`（`sha256(salt+password)`）

- [ ] **Step 1: 写失败测试 `tests/auth.test.js`**：`hashPassword('123456','abc')` 稳定输出；`requireUser` 对空 token 抛 `UNAUTHORIZED`；`pickWritable` 不适用于 users（认证字段单独校验）。

- [ ] **Step 2: 实现 `lib/auth.js` + `handlers/auth.js`**：`login` 用 `cloud.getWXContext().OPENID`，无 user 则创建（首个用户且 `config.ownerClaimed=false` 时给 `role='owner'` 并写回 config）；`register` 校验用户名唯一；`bindWechat` 冲突返回 `CONFLICT/err.auth.wechatBound`；`logout` 清 `sessionToken`。

- [ ] **Step 3: 登录页 + 我的页**：启动逻辑按 spec §3.5（有 token → `getMe`；无 → 静默登录；退出 → 登录页）。我的页显示昵称、角色、账号绑定状态。

- [ ] **Step 4: 部署并验证**

`wechatide ... cloud_fn_deploy`；模拟器：首次打开自动登录并进列表；「我的」显示 `owner`；退出 → 登录页 → 用账号密码注册 → 登录成功；再用微信登录回到原账号。

- [ ] **Step 5: Commit**

```bash
git add . && git commit -m "feat(auth): 微信静默登录 + 账号密码 + 绑定 + 退出"
```

---

### Task 4: 猫的读取（列表 / 详情 / 纪念墙 / 搜索 / 排序）

**Files:**
- Create: `cloudfunctions/api/handlers/cats.js`（读部分）
- Modify: `miniprogram/pages/index/*`、创建 `miniprogram/pages/detail/*`
- Test: `cloudfunctions/api/tests/project-cover.test.js`

**Interfaces:**
- Produces: `listCats({campus, includeMemorial})` → `{list}`（只返回 `approved` 且 `deleted=false`，按 `isInCatStar` 分组）
- Produces: `getCat({id})` → `{cat, comments}`（comments 在 Task 6 接）
- Produces: `resolveCover(photos, coverPhotoId) -> photoId`（纯函数，供 Task 8 复用）
- Produces: `aiAsk({question})` → 固定 `AI_NOT_CONFIGURED`；`dataTools` 只做 `listCats`/`getCat` 的薄封装（**本期不接模型**）

- [ ] **Step 1: 写失败测试**：`resolveCover` 在 `coverPhotoId` 为空时返回最早 `approved` 的 `photoId`；指向不存在 id 时也回退；只有 pending 图时返回 `null`。

- [ ] **Step 2: 实现 `resolveCover` + 读接口**（复用 Task 1 的 `projectCat`）。

- [ ] **Step 3: 列表页接真数据**：校区 tab、搜索（前端 `name.includes`）、排序（`likeTotal` / `createdAt`）；纪念墙 tab 只显示 `isInCatStar`。

- [ ] **Step 4: 详情页**：顶部大图（黑白 if 喵星）+ 昵称浮层 + 全部卡片字段 + 性别图标 + 简介 + 照片墙占位 + 评论占位。

- [ ] **Step 5: 预留 AI 接口**：`handlers/ai.js` 的 `aiAsk` 直接返回 `fail('AI_NOT_CONFIGURED','err.ai.notConfigured')`；`dataTools` 复用 `listCats`/`getCat`（同一套投影，**不得**直读集合）；前端 `utils/api.js` 加 `aiAsk()`，入口由 `config.aiEnabled` 控制显示，默认 `false` 不渲染。

- [ ] **Step 6: 验证**

部署后用 `cloud seed`（Task 10 前可手工插 2 条）看不到；模拟器确认：两个校区各显示、搜索"橘"生效、排序切换生效、纪念墙只显示喵星猫；控制台打印 `getCat` 返回体，**普通用户不含 `location`**。

- [ ] **Step 7: Commit** `feat(cats): 列表/详情/纪念墙/搜索/排序 + 服务端裁剪`

---

### Task 5: 点赞（可多次）

**Files:** Modify: `handlers/cats.js`、`miniprogram/pages/detail/*`
**Interfaces:** Produces `like({catId})` / `unlike({catId})` → `{count, likeTotal}`；`_id = ${userId}_${catId}`。

- [ ] **Step 1: 测试** `clamp(count, n) -> Math.max(0, count-n)` 纯函数，负数不为负。
- [ ] **Step 2: 实现 like/unlike**（`$inc` 更新 `cats.likeTotal`，与 `cat_likes.count` 同步）。
- [ ] **Step 3: 详情页点赞按钮**，喵星猫置灰。
- [ ] **Step 4: 验证**：连点 3 次 `likeTotal` +3；重进详情仍为 +3；再取消 1 次 -1。
- [ ] **Step 5: Commit** `feat(like): 多次点赞与取消`

---

### Task 6: 评论与禁言

**Files:** Create `handlers/comments.js`；Modify 详情页、admin 页
**Interfaces:** `addComment({catId, content})` → `{comment}`（≤200 字；`mutedUntil > now` 返回 `MUTED`）；`deleteComment({id})` 软删；`listComments({catId})`。

- [ ] **Step 1: 测试** `canComment(user, now)` 纯函数：禁言中 false，过期 true，admin true。
- [ ] **Step 2: 实现接口**，昵称写快照。
- [ ] **Step 3: 详情页评论区** + 输入框；管理员长按删除。
- [ ] **Step 4: 验证**：普通用户发评论成功；`muteUser` 30 天后发评论提示 `MUTED`；管理员删除后列表消失但文档仍在（软删）。
- [ ] **Step 5: Commit** `feat(comment): 评论与软删除（含禁言拦截）`

---

### Task 7: 提交 / 编辑 / 审批

**Files:** Create `handlers/review.js`；Create `miniprogram/pages/submit/*`、`pages/audit/*`
**Interfaces:** `submitCat`（普通用户 `status='pending'`，admin 直接 `approved`；同名同校区 `CONFLICT/err.cat.nameTaken`）；`updateCat`（普通用户写 `pendingEdit{fields,editBy,editAt}`）；`approve`（`$set` 合并）；`reject`（清 `pendingEdit` + 写 `rejectReason`）；`listPending`；`listMySubmissions`；`deleteCat`（软删 `deleted=true`，admin/owner）。

- [ ] **Step 1: 测试** `applyPendingEdit(cat, pendingEdit)` 只合并白名单字段，且不含 `location`；`deleteCat` 只写 `deleted=true` 不物理删除。
- [ ] **Step 2: 实现接口**，服务端强制 `pickWritable`。
- [ ] **Step 3: 提交页 / 审批页 / 我的提交**。
- [ ] **Step 4: 验证**：普通用户提交 → 状态待审 → 管理员通过 → 列表出现；普通用户编辑 → 管理员页面看到 `pendingEdit`；通过后字段生效。
- [ ] **Step 5: Commit** `feat(review): 提交/编辑/审批闭环`

---

### Task 8: 传图 / 选封面 / 删图

**Files:** Create `handlers/photos.js`；Modify 详情页
**Interfaces:** `uploadPhoto({catId, fileId})` → `{photo}`（校验 fileId 前缀 `cloud://cloud1-d1gyl87gyfa4f8a64`）；`setCover({catId, photoId})`；`deletePhoto({catId, photoId})`（若是封面则置空，回退由 `resolveCover` 处理）。

- [ ] **Step 1: 测试** `deletePhoto` 对 `coverPhotoId` 的影响（纯函数 `removePhoto(photos, coverPhotoId, photoId) -> {photos, coverPhotoId}`）。
- [ ] **Step 2: 实现接口**，写 `uploaderNickname` 快照（`nicknameSet=false` 时为 null）。
- [ ] **Step 3: 详情页照片墙 + 上传按钮**（`wx.chooseMedia` → `compressImage` 重试至 ≤150KB → `uploadFile`）。
- [ ] **Step 4: 验证**：上传 2 张图，卡片封面=最早一张；管理员设封面后卡片变；删封面后回退到另一张。
- [ ] **Step 5: Commit** `feat(photo): 传图/选封面/删图与封面回退`

---

### Task 9: 管理（用户列表 / 任命 / 移交 / 禁言 / 联系方式）

**Files:** Create `handlers/admin.js`；Create `miniprogram/pages/users/*`
**Interfaces:** `listUsers`（owner 全量，admin 只读昵称与角色）；`setRole({userId, role})`（仅 owner）；`transferOwner({userId})`（目标须为 admin，原 owner 降为 admin）；`muteUser({userId, days})`（0=解禁）；`updateContact`。

- [ ] **Step 1: 测试** `canSetRole(actor, target, role)`：owner 可设 admin，admin 不可，owner 不可降级自己（除移交）。
- [ ] **Step 2: 实现接口**。
- [ ] **Step 3: 用户管理页**（owner 可见）。
- [ ] **Step 4: 验证**：owner 任命一个 admin；该 admin 看不到"任命"按钮；移交后原 owner 变成 admin。
- [ ] **Step 5: Commit** `feat(admin): 角色/移交/禁言/联系方式`

---

### Task 10: 种子数据 + 演示彩排

**Files:** Create `cloudfunctions/api/handlers/seed.js`；Create `scripts/seed.js`（可选）
**Interfaces:** `seed` / `reset`（仅 owner 或本地调用）。

- [ ] **Step 1: 写 seed**：西土城 5 只、沙河 5 只，9 只带 `sex`，沙河 1 只 `sex=null`，2 只 `isInCatStar`，每只 2–3 条评论，`likeTotal` 已知；图片用占位图上传云存储。
- [ ] **Step 2: 灌数据**：调 `seed`，确认 10 只猫 + 评论 + 点赞数。
- [ ] **Step 3: 走 9 步验收脚本**（spec §6），逐步记录结果。
- [ ] **Step 4: 上传体验版**：`wechatide ... upload --project <path> --upload-version 1.0.0`，设为体验版。
- [ ] **Step 5: 真机复验 + 录一版备用视频。**
- [ ] **Step 6: Commit** `chore(seed): 种子数据与演示彩排`

---

## 执行约定

- 每个 Task 一个 PR，按 `CONTRIBUTING.md` 写「怎么验证的」；认证、location 裁剪、审批流三个 PR 等 owner Approve。
- 云函数改动后必须重新 `cloud_fn_deploy` 才算完成（本地测试通过 ≠ 线上生效）。
- 前端页面无自动化测试，验证一律用模拟器 + console 截图，写进 PR 描述。
- 时间不够时的砍单线见 spec §7；PR 序号不变，被砍的任务直接跳过并在 PR 描述里注明。
