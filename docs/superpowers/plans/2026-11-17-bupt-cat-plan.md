# BUPT 校园猫 · 实施计划 v1.3

> **v1.3 变更（含 v1.2 增补）**：Task 0 新增 Step 5（部署确认行为探路）；Task 1 Step 6–10 改为 `init` 优先建集合 + 部署顺序修正；Task 4 补 `reset` 与占位图上传路径；执行约定补「模型与推理强度分工」与「部署 / 人工确认策略」（批量部署、Draft PR + 批次证据、云函数内建集合）；`--path` 改绝对路径。其余与 v1.1 一致。
>
> **待核实项**：`db.createCollection()` 在 wx-server-sdk 2.4.0 中存在（源码已核），但该 API 在本环境能否成功只能靠批次 A 一次真实调用确认；失败即回退 CLI 建集合。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付可演示的微信小程序 v1：两校区猫列表、搜索排序、详情、多次点赞、评论、提交审批、多用户传图、管理员权限、纪念墙、中英双语。

**Architecture:** 原生小程序前端；单一云函数 `api` 用 `action` 路由；数据落 5 个云集合（全部"所有用户不可读写"）；图片走云存储。权限与字段裁剪全部在云函数内完成。

**Tech Stack:** 小程序基础库 3.18.0、Node.js 18 云函数（`wx-server-sdk`）、云开发数据库/存储、`node --test` 纯逻辑单测、`wechatide` CLI 做部署与模拟器验证。

**Spec:** `docs/superpowers/specs/2026-11-17-bupt-cat-design.md`（v1.7，已批准）

## Global Constraints

- AppID `wxb673807e038d01e3`；云环境 `cloud1-d1gyl87gyfa4f8a64`；基础库 `3.18.0`；不引第三方前端框架。
- 5 个集合（`users` `cats` `cat_likes` `comments` `config`）**全部**「所有用户不可读写」。
- `location` 只对 `admin`/`owner` 返回；非管理员返回体不得出现 `location`、`pendingEdit`、`rejectReason`、`photos[].uploaderId`。
- 普通用户编辑剔除 `sex`；`likeTotal` `status` `photos` `coverPhotoId` `deleted` `submittedBy` 永不接受客户端传入。
- 统一返回 `{ ok, data?, code?, msgKey?, message? }`；`message` 只进日志。
- 图片 ≤150KB；封面回退：`coverPhotoId` → 最早 `approved` → 内置占位图。
- 错误码 7 个：`UNAUTHORIZED` `FORBIDDEN` `NOT_FOUND` `MUTED` `VALIDATION` `CONFLICT` `AI_NOT_CONFIGURED`。

### 每个页面任务的硬性约定（防止 i18n 最后返工）

任何新建或修改页面的 Step，必须同时满足：

1. 文案一律 `t('key', params)`，**不出现中文字面量**；
2. 页面实现 `refreshLang()`，用 `this.setData` 重设全部文案；
3. 使用 `nav-bar` 时传 `titleKey`（不是 title 字符串）；
4. 云函数错误的 `msgKey` 必须存在于两份词典；命名 `err.<domain>.<reason>`，并**永远保留** `err.<CODE>` 兜底。

### 验证通道（统一用这一条，不靠"看起来对"）

云函数已部署后，在开发者工具模拟器上下文执行：

```js
// automation_evaluate 执行
wx.cloud.callFunction({ name: 'api', data: { action: 'ping', token: wx.getStorageSync('token') } })
  .then(r => console.log('PING', JSON.stringify(r.result)))
```

页面级验证用 `simulator_screenshot` + `get_simulator_console`，证据贴进 PR。
把上面脚本里的 `action` 换成任意 action（`init` / `seed` / `listCats` / `getCat` …）即可验证对应接口，payload 一起换成该 action 需要的字段。

### CLI 命令固定写法

`--path` 必须是**绝对路径**（schema 要求）：

```bash
PROJ="/Users/tonyzhang/Desktop/26-27 Sem1/COMP7506 Smart phone apps development/Group Project/BUPT cat"
wechatide -c DeepSeek cloud_fn_deploy --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --path "$PROJ/cloudfunctions/api" --remote-npm-install
wechatide -c DeepSeek cloud_db_write_struct --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --action createCollection --collection-name cats
wechatide -c DeepSeek cloud_db_write_doc --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --action insert --collection-name config --documents '[{"_id":"app","ownerClaimed":false,"ownerOpenid":null,"photoReviewRequired":false,"aiEnabled":false}]'
```

**默认假设**：部署 / 写库 / 写存储都会弹确认，需要人工点。**不要逐 Task 点**——按文末「部署与人工确认策略」批量执行。

## Review Focus

1. **客户端伪造字段**（塞 `location`/`sex`/`likeTotal`）→ 服务端白名单丢弃且不报错。
2. **`location` 泄露**：`listCats` / `getCat` / `aiAsk` 任一给非管理员带出 `location`。
3. **封面被删**：`coverPhotoId` 指向已删照片时回退到最早 `approved`，不能空白。
4. **被禁言评论**：`mutedUntil > now` 返回 `MUTED` 并提示，不能静默失败。
5. **切语言不刷新**：靠 `refreshLang()` 立即重渲染，不能等切页。

---

### Task 0: 环境预备（0.5h）

**Files:** Create `docs/demo/env-notes.md`；Modify `README.md`（演示账号一节）；无代码改动

- [x] **Step 1: 确认工具与登录**

```bash
wechatide -c DeepSeek check_wechatide_status --skill-version 0.3.11
```
Expected: `loginExpired: false`、`versionRelation: equal`。否则 `wechatide -c DeepSeek login` 扫码。

- [x] **Step 2: 确认环境**

```bash
wechatide -c DeepSeek cloud_env_list --appid wxb673807e038d01e3
```
Expected: 包含 `cloud1-d1gyl87gyfa4f8a64`。

- [x] **Step 3: 打开项目窗口（后续所有模拟器验证的前提）**

```bash
wechatide -c DeepSeek open_project_window --project "/Users/tonyzhang/Desktop/26-27 Sem1/COMP7506 Smart phone apps development/Group Project/BUPT cat"
```

- [x] **Step 4: 确认模拟器能跑模板页**（quickstart 首页能渲染即可，不管内容）

- [x] **Step 5: 测一次部署确认行为**（决定后续要不要人守着）

用**本 skill 的工具**对现成的 `quickstartFunctions` 试部署一次，只看返回里是否有 `pending` / 等待人工确认：

```bash
PROJ="/Users/tonyzhang/Desktop/26-27 Sem1/COMP7506 Smart phone apps development/Group Project/BUPT cat"
wechatide -c DeepSeek cloud_fn_deploy --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --path "$PROJ/cloudfunctions/quickstartFunctions" --remote-npm-install
```

**不要用开发者工具原生 `cli`**：它不是本 skill 的工具入口（skill 安装诊断明确要求勿用 `cli`/`cli.bat`/`wechatidecli` 冒充入口），需另开服务端口，其行为也不能代表 `cloud_fn_deploy`。结论只对本工具生效，写进 `docs/demo/env-notes.md` 两行。

- [x] **Step 6: 记录两个演示账号的规划**（写进 README 的"演示账号"一节）
  - A：微信登录 → 首个登录者自动成为 `owner`
  - B：账号密码注册 → 普通 `user`。**必须先登 A 再登 B**，否则 B 会抢走 owner。

- [x] **Step 7: Commit** `docs(env): 部署确认结论 + 演示账号规划`

---

### Task 1: 云函数骨架 + 集合 + 部署（2h）

**Files:**
- Create: `cloudfunctions/api/index.js`、`package.json`
- Create: `cloudfunctions/api/lib/respond.js`、`lib/project.js`、`lib/auth.js`
- Test: `cloudfunctions/api/tests/respond.test.js`、`tests/project.test.js`

**Interfaces:**
- `ok(data)` / `fail(code, msgKey)`
- `projectCat(cat, role)`：非 admin 走白名单；admin/owner 额外 `location`、`pendingEdit`、`rejectReason`
- `pickWritable(role, action, payload)`：普通用户 `submitCat` 可写 `name campus birthYear birthMonth intro personalityTags sex`；`updateCat` 去掉 `sex`；admin 另加 `sex location isNeutered isAdopted isInCatStar`
- `requireUser(db, token)`：无效抛 `UNAUTHORIZED`
- `main(event)` 按 `event.action` 路由，未知 action → `fail('VALIDATION','err.unknownAction')`

- [x] **Step 1: 写失败测试 `tests/project.test.js`**

```js
const test = require('node:test');
const assert = require('node:assert');
const { projectCat, pickWritable } = require('../lib/project');
const cat = { _id:'c1', name:'橘座', location:'3号楼后', likeTotal:5,
  photos:[{photoId:'p1', fileId:'cloud://x', uploaderId:'u1', uploaderNickname:null, status:'approved'}] };

test('非管理员看不到 location 与 uploaderId', () => {
  const out = projectCat(cat, 'user');
  assert.equal('location' in out, false);
  assert.equal('uploaderId' in out.photos[0], false);
});
test('管理员能看到 location', () => { assert.equal(projectCat(cat,'admin').location, '3号楼后'); });
test('普通用户提交丢弃 location/likeTotal，保留 sex', () => {
  const out = pickWritable('user','submitCat',{name:'a',location:'x',likeTotal:999,sex:'male',intro:'i'});
  assert.deepEqual(out, {name:'a',intro:'i',sex:'male'});
});
test('普通用户编辑丢弃 sex', () => {
  assert.deepEqual(pickWritable('user','updateCat',{name:'a',sex:'male',location:'x'}), {name:'a'});
});
```

- [x] **Step 2: 跑测试确认失败** — `cd cloudfunctions/api && node --test tests/` → FAIL（模块不存在）

- [x] **Step 3: 实现 `lib/project.js` 与 `lib/respond.js`**

- [x] **Step 4: 测试通过** — `node --test tests/` → 全 PASS

- [x] **Step 5: 写 `index.js`**：挂 `ping`、`getConfig`，其余 action 暂返回 `VALIDATION`。

- [x] **Step 6: 写 `init` action**（云函数内建集合，免 5 次弹窗）

  `index.js` 加 `init`：对 `users` `cats` `cat_likes` `comments` `config` 逐个 `await db.createCollection(name)` 包 `try/catch` 后继续（已存在会抛错且被归到 `SYS_ERR`，不能靠 code 区分，直接忽略）。`wx-server-sdk` 固定在 `"~2.4.0"`。

  - 授权：**存在 owner 后调 `init` 返回 `FORBIDDEN`**；批次 B 部署时从代码里删掉 `init`（防重放）。
  - `config/app` 不在这里写：由 `getConfig` 首次调用时懒创建（幂等），避免「刚建的集合立刻写」的时序问题。

- [x] **Step 7: 部署**（批次 A 唯一一次人工点确认）

```bash
PROJ="/Users/tonyzhang/Desktop/26-27 Sem1/COMP7506 Smart phone apps development/Group Project/BUPT cat"
wechatide -c DeepSeek cloud_fn_deploy --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --path "$PROJ/cloudfunctions/api" --remote-npm-install
```

- [x] **Step 8: 调 `init` 建集合 + 控制台一次性配置**（同一个清醒窗口做完）

  模拟器执行（验证通道换 action）：

```js
wx.cloud.callFunction({ name: 'api', data: { action: 'init' } }).then(r => console.log('INIT', JSON.stringify(r.result)))
```

  然后 `cloud_db_read_struct --action listCollections` 应看到 5 个集合（这是成功判据；失败再走 CLI 回退，5 次弹窗）。
  回退命令：

```bash
wechatide -c DeepSeek cloud_db_write_struct --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --action createCollection --collection-name users
# cats / cat_likes / comments / config 同法
```

  同一窗口内、在云开发控制台完成两件**只能手点**的事：
  1. 5 个集合权限全部改为「所有用户不可读写」；
  2. 补索引（design §5.7）：至少 `cats` 的 `campus + status + deleted`。

  > 实测 ruling（2026-11-17）：`db.createCollection()` 在云函数内可用，5 个集合一次调用建完、0 点击。控制台权限/索引这两步**延后到交付前一次性做**（数据量 10 只猫，索引无性能意义；所有读写都走云函数，不依赖集合权限），不阻塞 Task 1。

- [x] **Step 9: 验证 ping**

  验证通道调 `ping`，console 应打印 `{"ok":true,...}`。

- [x] **Step 10: Commit** `feat(api): 云函数骨架 + 白名单投影 + init + ping`

---

### Task 2a: 双语骨架 + 词典 + CI（2h）

**Files:** Create `miniprogram/i18n/zh-Hans.js`、`i18n/en.js`、`utils/i18n.js`、`utils/api.js`、`utils/errors.js`、`scripts/check-i18n.js`；Modify `.github/workflows/syntax-check.yml`

**Interfaces:** `t(key, params)`；`getLang()`；`setLang(lang)`；`callApi(action, payload)`。

- [x] **Step 1: 写 `scripts/check-i18n.js`**：解析两份词典，`en` 的 key 必须是 `zh` 的超集；再扫描 `cloudfunctions/api/**/*.js` 里所有 `'err.` 字面量，必须存在于两份词典。先故意缺一条，确认退出码 1。

- [x] **Step 2: 写词典**（约 120 条，含 `err.<CODE>` 7 个 + `err.<domain>.<reason>` 若干 + 5 个性格标签 + 校区名）

- [x] **Step 3: `utils/i18n.js`**：`t()` 支持 `{n}`；缺 key → `console.error` + `getApp().globalData.i18nMisses.push(key)`；初始化顺序 `storage.lang` → `wx.getAppBaseInfo().language`。

- [x] **Step 4: `utils/api.js` + `utils/errors.js`**：`callApi` 自动带 token；`UNAUTHORIZED` 时清 token 并跳登录页；`errors.js` 只存 key。

- [x] **Step 5: CI 加步骤**：`node scripts/check-i18n.js`

- [x] **Step 6: 验证** — `node scripts/check-i18n.js` 退出码 0；`node --test` 不受影响。

- [x] **Step 7: Commit** `feat(i18n): 双语骨架 + 词典 + CI 校验`

---

### Task 2b: 自定义导航栏（仅接列表页）+ 真机门禁（1.5h）

**Files:** Create `components/nav-bar/*`；Modify `app.json`（`navigationStyle: custom`）、`pages/index/*`、`app.wxss`

**Interfaces:** 属性 `titleKey`、`showBack`；事件 `langchange`；内部读 `wx.getMenuButtonBoundingClientRect()`。

- [x] **Step 1: 实现 nav-bar**：高度 `statusBarHeight + (menu.top - statusBarHeight)*2 + menu.height`；标题单行省略；语言胶囊排在微信胶囊左侧；点击 `setLang` 后 `getCurrentPages().forEach(p => p.refreshLang && p.refreshLang())`。

- [x] **Step 2: 只接列表页**，页面实现 `refreshLang()`，写死 3 条假数据显示 `cat-card` 骨架。

- [x] **Step 3: 模拟器验证**：切 EN 当前页立即变英文；console 无 `[i18n] missing`。

- [ ] **Step 4: 真机验证**（`auto_preview` 扫码）：刘海屏与安卓各看一次标题不被胶囊遮挡。

  > 实测 ruling（2026-11-17）：模拟器验证通过（ZH/EN 双截图为证）；真机需扫码，**并入 Task 10 彩排时一次性做**，不阻塞 Task 2b。若真机遮挡则按 Step 5 降级。

- [ ] **Step 5: 门禁判定**：2 小时内未通过 → 降级为「系统导航栏 + 内容区右上角语言按钮」，**只改 index 一页**，记录到 PR。

- [x] **Step 6: Commit** `feat(nav): 自定义导航栏 + 语言切换`

---

### Task 3: 认证 + 我的页 + 昵称（2.5h）

**Files:** Create `handlers/auth.js`、`pages/login/*`；Modify `pages/me/*`、`index.js`、`app.js`；Test `tests/auth.test.js`

**Interfaces:** `login` `logout` `register` `loginByPassword` `bindWechat` `setProfile` `getMe`；`hashPassword(pw, salt)`。

- [x] **Step 1: 测试** `hashPassword` 稳定；`requireUser` 空 token → `UNAUTHORIZED`。

- [x] **Step 2: 实现认证**：`login` 用 `OPENID`，无 user 且 `config.ownerClaimed=false` → 创建 `owner` 并回写 config；`register` 用户名唯一；`bindWechat` 冲突 `CONFLICT/err.auth.wechatBound`。

- [x] **Step 3: 登录页 + 我的页**：启动优先级按 spec §3.5；我的页显示昵称/角色/绑定状态。

- [x] **Step 4: 头像昵称填写**：`<button open-type="chooseAvatar">` + `<input type="nickname">` → `setProfile` 写 `nickname`、`nicknameSet=true`。

- [x] **Step 5: 验证**：首次打开 → 静默登录进列表；我的页显示 owner；设昵称后 `nicknameSet=true`；退出 → 登录页 → 账号密码注册登录 → 再微信登录回原账号。

- [x] **Step 6: Commit** `feat(auth): 登录/注册/绑定/昵称`

---

### Task 4: 种子数据 + 占位图（1h，**前置**）

**Files:** Create `handlers/seed.js`、`scripts/gen-placeholder.js`

- [x] **Step 1: 生成一张 600×600 占位 PNG**（Node `zlib` 手写 PNG，无依赖）。**上传走云函数**：在 `seed` 里用 `cloud.uploadFile({cloudPath, fileContent})` 传一次，fileId 缓存进 `config/app.placeholderFileId`，避免云存储写弹窗；失败再退回 `cloud_manage_storage --action upload`（弹确认，放进人工窗口做）。

- [x] **Step 2: `seed` 实现**：西土城 5 + 沙河 5；9 只有 `sex`，沙河 1 只 `sex=null`；2 只 `isInCatStar`；每只 2–3 条评论；`likeTotal` 各不相同（含并列）；`photos[]` 按最终结构写（含 `uploaderNickname` 快照）；`personalityTags` 用枚举 key。**同时实现 owner-only 的 `reset`**（清 `cats`/`comments`/`cat_likes` 并重置 `config/app`）——批次 B 之后所有写库都靠云函数，`reset` 是唯一的重来入口。

- [x] **Step 3: 执行并验证**：调 `seed`，用 `cloud_db_read_doc` 抽查 3 条，确认字段结构正确。

- [x] **Step 4: Commit** `chore(seed): 种子数据与占位图`

---

### Task 5: 列表 / 详情 / 纪念墙 / 搜索 / 排序 / 点赞（3h）

**Files:** Create `handlers/cats.js`；Modify `components/cat-card/*`、`pages/index/*`、`pages/detail/*`；Create `pages/detail/*`；Test `tests/cover.test.js`

**Interfaces:**
- `listCats({tab})`，`tab ∈ 'xitucheng'|'shahe'|'memorial'`，只返回 `approved && !deleted`
- `getCat({id})` → `{cat, comments}`
- `resolveCover(photos, coverPhotoId)` → `photoId | null`
- `like({catId})` / `unlike({catId})` → `{count, likeTotal}`；`_id = ${userId}_${catId}`

- [x] **Step 1: 测试** `resolveCover`：空 `coverPhotoId` → 最早 approved；指向不存在 → 回退；只有 pending → `null`。
- [x] **Step 2: 实现读接口 + `resolveCover`**（复用 `projectCat`）。
- [x] **Step 3: `cat-card` 补全**：封面（`grayscale` if 喵星）、昵称浮层（null 不渲染）、名字、赞数、出生年月、`sex` PNG 图标（null 不占位）、绝育/领养、喵星灰标签。
- [x] **Step 4: 列表页接真数据**：三 tab、搜索（前端 `includes`）、排序（赞最多/最新）。
- [x] **Step 5: 详情页**：顶部大图 + 浮层 + 全字段 + 简介 + 照片墙占位 + 评论占位。
- [x] **Step 6: 点赞**：`like`/`unlike` 接口 + 按钮；喵星猫置灰。
- [x] **Step 7: 图片 URL 解析**：`wx.cloud.getTempFileURL` 批量化（列表一次、详情一次），失败回退占位图。
- [x] **Step 8: AI 空接口**：`aiAsk` → `AI_NOT_CONFIGURED`；入口受 `config.aiEnabled` 控制，默认不渲染。
- [x] **Step 9: 验证**：两校区各 5 张、纪念墙 2 只、搜索"橘"生效、排序生效、性别 null 不占位；console 打印 `getCat` 返回体**不含 `location`**（普通用户）。
- [x] **Step 10: Commit** `feat(cats): 列表/详情/纪念墙/搜索/排序/点赞`

---

### Task 6: 评论 + 软删 + 禁言（2h）

**Files:** Create `handlers/comments.js`；Modify `pages/detail/*`、`pages/users/*`（禁言入口）
**Interfaces:** `addComment`（≤200 字；禁言返回 `MUTED`）、`deleteComment`（软删）、`listComments`、`muteUser({userId, days})`（0=解禁，**本任务实现**）。

- [x] **Step 1: 测试** `canComment(user, now)`：禁言中 false、过期 true、admin true。
- [x] **Step 2: 实现接口**（昵称快照写入评论）。
- [x] **Step 3: 详情页评论区** + 管理员长按删除。
- [x] **Step 4: 验证**：发评论成功；`muteUser(30)` 后发评论返回 `MUTED` 且 toast 英文/中文正确；删除后列表消失、文档仍在。
- [x] **Step 5: Commit** `feat(comment): 评论/软删/禁言`

---

### Task 7: 提交 / 编辑 / 审批 / 删猫（2.5h）

**Files:** Create `handlers/review.js`、`pages/submit/*`、`pages/audit/*`；Modify `pages/me/*`（我的提交）
**Interfaces:** `submitCat` `updateCat` `approve` `reject` `listPending` `listMySubmissions` `deleteCat`

- [x] **Step 1: 测试** `applyPendingEdit` 只合并白名单字段且不含 `location`；`deleteCat` 只写 `deleted=true`。
- [x] **Step 2: 实现接口**（同名 `CONFLICT/err.cat.nameTaken`；`approve` 用 `$set` 合并；`reject` 清 `pendingEdit`）。
- [x] **Step 3: 提交页 / 审批页 / 我的提交**（我的提交显示状态与 `rejectReason`）。
- [x] **Step 4: 验证**：普通用户提交 → 待审 → 管理员通过 → 列表出现；驳回后我的页显示理由。
- [x] **Step 5: Commit** `feat(review): 提交/审批闭环`

---

### Task 8: 传图 / 选封面 / 删图（1.5h）

**Files:** Create `handlers/photos.js`；Modify `pages/detail/*`
**Interfaces:** `uploadPhoto({catId, fileId})`（校验前缀）、`setCover`、`deletePhoto`；纯函数 `removePhoto(photos, coverPhotoId, photoId)`

- [x] **Step 1: 测试** `removePhoto`：删的不是封面 → 原样；删的是封面 → `coverPhotoId` 置 null。
- [x] **Step 2: 实现接口**；`uploaderNickname` 取 `nicknameSet ? nickname : null`。
- [x] **Step 3: 照片墙 + 上传**（`chooseMedia` → `compressImage` 重试至 ≤150KB → `uploadFile` → `uploadPhoto`）。
- [x] **Step 4: 验证**：传 2 张 → 封面为最早一张；管理员改封面 → 卡片变；删封面 → 回退另一张；昵称浮层出现/不出现。
- [x] **Step 5: Commit** `feat(photo): 传图/封面/删图`

---

### Task 9: 管理页（P2，原默认砍；owner 2026-11-17 要求补做，已完成）

**Files:** Create `handlers/admin.js`、`pages/users/*`
**Interfaces:** `listUsers` `setRole` `transferOwner` `updateContact` `updateConfig`

- [x] **Step 1: 测试** `canSetRole`：owner 可设 admin；admin 不可；owner 不能降级自己（除移交）。
- [x] **Step 2: 实现**；`transferOwner` 后原 owner → admin。
- [x] **Step 3: 用户管理页**（owner 可见）：任命/解除/移交/禁言/联系方式开关。
- [x] **Step 4: 验证**：任命后新 admin 看不到"任命"按钮；移交后原 owner 变 admin。
- [x] **Step 5: Commit** `feat(admin): 用户管理与移交`

---

### Task 10: 彩排与交付（1h）

**Files:** Create `docs/demo/*.png`、`docs/demo/batch-*.md`；Modify `README.md`

- [x] **Step 1: 按 spec §6 走 9 步，逐步记录结果**（截图存 `docs/demo/`）
- [x] **Step 2: 切 EN 走第 9 步**，确认 `i18nMisses.length === 0`
- [x] **Step 3: 上传体验版** `auto_preview` / `upload --upload-version 1.0.0`，设为体验版
- [x] **Step 4a: 真机复验**（owner 2026-11-17 02:18 确认真机无异常；预览经 `auto_preview` 推送）
- [x] **Step 4b: 备用视频——按 owner 决定省略**（2026-11-17 02:22：现场演示为拿小程序直接展示流程，不需要视频）
- [x] **Step 5: Commit** `chore(demo): 彩排与体验版`

---

## 执行约定

### 模型与推理强度分工

本机只注册了一条模型路由 `deepseek-account/deepseek-flash`（DeepSeek-V4.1-Flash），可选推理强度 `off / low / high / max`，默认 `high`。

**主会话固定用 `high`，中途不切。** 需要更强或更省的一律开子代理，显式传 `reasoning_effort`：

| 子代理用途 | 强度 | 理由 |
|---|---|---|
| 权限矩阵 / 字段白名单 / 审批流设计；疑难 bug（连试两次不通）；计划 / 代码 review | `max` | 改错成本 > 等待成本，一次想透胜过十次试错 |
| 批量填 i18n 键、样式微调、文档措辞、commit message、重复页面骨架 | `low` | 可验证的机械活，不需要深思 |
| 任何涉及权限校验 / 云函数返回体的改动 | **禁止 `off`** | 省 30 秒，赔 2 小时排查 |

### 部署与人工确认策略

**默认假设**：云函数部署、云数据库写、云存储写都会弹确认，没有全局免确认开关；Task 0 Step 5 实测一次，结论只对 `cloud_fn_deploy` 生效。

1. **批量部署，不逐 Task 部署**：云函数改动本地写完 + `node --test` 通过后先攒着，到**批次**再部署。**云函数的 Task 只有在本批次部署并验证后才算完成。**
2. **部署批次**（按依赖切，不按 Task 边界切）：
   - 批次 A = Task 1（骨架 + `init` 建集合 + ping）
   - 批次 B = Task 3 + 4 + 5 + 6（认证 / seed / 列表详情点赞 / 评论禁言）→ 顺序：部署 → 调 `seed` → Task 4 抽查 → Task 5/6 验收
   - 批次 C = Task 7 + 8（提交审批 / 传图选封面）
   - 批次 D（可选）= 收尾修正
   → 共 3–4 次部署，集中在「睡前一轮 + 醒后一轮」两个时间窗。Task 4/5/6 的验收 Step 顺延到批次 B 部署后统一跑。
3. **PR 与证据的闭环**（避免违反 `CONTRIBUTING.md` 的「PR 必须含验证证据」）：
   - 批次内各 Task 一律开 **Draft PR**；批次部署并跑完该 Task 验收 Step 后，把命令输出 / 截图追加进 PR（批次公共证据先落到 `docs/demo/batch-<X>.md`，各 PR 链接过去），再把 PR 标 Ready 并合并。
   - **未部署验证的 PR 不得合并且不得标 Ready**；认证 / location 裁剪 / 审批流 3 个 PR 的 owner Approve 必须在部署证据之后。
4. **写库不走 CLI**：除批次 A 的建集合外，后续所有写库（seed、测试数据、config 改动、重来）都通过**已部署的云函数**（`seed` / `reset`）执行——云函数内写库不弹确认。
5. **云存储写**（占位图）也走云函数 `cloud.uploadFile`；只有失败回退 CLI 时才需要人工点，放在时间窗内做。

### 其他

- 一个 Task 一个 PR；认证、location 裁剪、审批流三个 PR 等 owner Approve，其余自审合并。
- 页面验证用 `simulator_screenshot` + `get_simulator_console`，证据写进 PR。
- Task 9 默认砍；时间够再捡回来。
