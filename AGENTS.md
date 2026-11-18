# AGENTS.md — BUPT 校园猫

微信小程序（原生 WXML/WXSS/JS）+ 微信云开发。前端在 `miniprogram/`，全部后端能力集中在一个云函数 `cloudfunctions/api`。不要引入新框架、构建器或包管理器工程。

## 命令（除特别说明均在本文件所在目录执行）

```bash
# 云函数单测（node:test + 内存假 db，不需要装依赖、不需要云环境）
cd cloudfunctions/api && node --test tests/*.test.js

# 只跑一个测试文件
cd cloudfunctions/api && node --test tests/delete-photos.test.js

# JS 语法检查（CI 同款，注意排除 node_modules）
find miniprogram cloudfunctions -name '*.js' -not -path '*/node_modules/*' -exec node --check {} \;

# i18n 词典：中英 key 对齐、占位符一致、代码里 t() 引用的 key 都存在
node scripts/check-i18n.js

# 云端 / 客户端品种目录一致性
node scripts/check-breeds.js

# 性格标签一致性：客户端 TAG_DEFS / MAX_TAGS、服务端 TAG_KEYS、双语 tag.*
node scripts/check-tags.js

# 重新生成内置图标/占位图（改图片资源时用；会覆盖 miniprogram/images）
python3 scripts/gen-assets.py
```

部署云函数（在仓库根执行；返回 `pending + taskId` 后必须在微信开发者工具里人工点「确认」，再用 `wechatide -c DeepSeek polling_task_result --task-id <id>` 查结果；不要重复发部署）：

```bash
wechatide -c DeepSeek cloud_fn_deploy --appid wxb673807e038d01e3 --env cloud1-d1gyl87gyfa4f8a64 --path "$(pwd)/cloudfunctions/api" --remote-npm-install
```

编译模拟器、页面点击/截图、读云数据库/云存储，用 `wechatide` 工具（`simulator_refresh`、`automation_*`、`cloud_db_read_doc`、`cloud_query_storage` 等），不要自己起服务器。没有 root `package.json`，没有 install / dev / build / lint / typecheck / format 脚本；CI 只做语法 + i18n + 品种 + 标签 + 云函数测试（见 `.github/workflows/syntax-check.yml`）。

## 架构

- `miniprogram/pages/<name>/`：页面。新增页面**必须**同步在 `miniprogram/app.json` 的 `pages` 注册，并在页面 `.json` 的 `usingComponents` 注册用到的组件。
- `miniprogram/utils/api.js`：前端唯一后端入口 `callApi(action, payload)`，自动带 storage 里的 `token`，20s 超时；服务端 `{ok:false}` 会转成带 `code` / `msgKey` 的 Error，页面用 `utils/errors.js` 的 `keyForError` 取文案 key。
- `cloudfunctions/api/index.js`：唯一云函数入口，`ACTIONS` 表把 action 映射为 `{ auth, run }`（`auth: true | 'optional' | false`）。新增 action 必须同时改这里并补测试。
- `cloudfunctions/api/handlers/`：按域拆分（cats、cats-admin、photos、comments、favorites、auth、account、admin、stats、seed、maintenance）。
- `cloudfunctions/api/lib/`：`router/respond`（统一 `{ok,data}` / `{ok:false,code,msgKey}`）、`auth`（token → users 表）、`project`（字段白名单投影）、`cat-store`（photos 写锁）、`bootstrap`（集合/config 初始化）。
- `cloudfunctions/api/tests/`：`node:test` + `tests/fake-db.js` 内存数据库，覆盖 handler 逻辑；不需要 `wx-server-sdk`，不要为了跑测试去 `npm install`。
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
- **页面入口**：自定义导航统一用 `components/nav-bar`；未登录时「我的」页标题为「登录」并收起 tabBar、登录页无返回箭头/无 tabBar（`utils/access.js` + `utils/tabbar.js` 的 `syncTabBarVisibility`），改认证流程不要破坏这套入口控制。
- **风格**：沿用现有代码——2 空格缩进、分号、单引号、中文注释；仓库没有 ESLint / Prettier / TS 配置，不要新增，也不要顺手全量格式化。
- 数据库 7 个集合（`users`/`cats`/`cat_likes`/`cat_favorites`/`cat_relations`/`comments`/`config`）客户端权限均为「所有用户不可读写」，读写只走云函数；角色 `user < admin < owner`。
- 新增功能同步更新：`docs/PRD-v2.md`（版本/验收条目）与 `docs/demo/acceptance.md`（验证结果 + 截图放 `docs/demo/`）。

## 环境与坑

- AppID `wxb673807e038d01e3`；云环境 `cloud1-d1gyl87gyfa4f8a64`（写死在 `miniprogram/app.js`）；基础库 3.18.0。
- 云函数默认超时 3s，批量审核/上传冷启动可能超时；owner 需在云开发控制台把 `api` 超时调到 20s（命令行改不了）。
- 云函数部署、云数据库/云存储写操作会在微信开发者工具弹确认框，需要人工点；无法无人值守。
- **云存储权限必须保持「所有用户可读，仅创建者可写」**（云开发控制台 → 存储 → 权限设置）。若改成「仅创建者可读写」，非上传者微信用户 `wx.cloud.getTempFileURL` 全部失败，所有照片/头像会静默回退灰猫占位图（2026-11-18 体验版事故根因，客户端不报错，极难排查）。验证：无签名裸 URL `https://<env>.<bucket>.tcb.qcloud.la/<cloudPath>` 应返回 200，返回 403 即权限被收紧。
- 部署前如已有 pending 的部署任务，先 `polling_task_result` 查旧 taskId，不要直接重发。
- 真机预览 / 体验版：URL 校验开关只在开发者工具和真机调试生效；**上传体验版必须先征得 owner 明确同意**。
- **真实云环境数据红线**：只用自己的临时猫/临时照片做端到端测试，结束后清理；不要跑 `reset` / `seed` 重建演示数据，不要删除用户提交或演示猫的照片。
- `project.private.config.json` 与 `*.docx` 是机器本地/用户文件，已被 `.gitignore` 忽略，不要提交；`node_modules/`、`miniprogram_npm/` 也不要提交。
- 日期按 +08:00（Asia/Hong_Kong）理解「本月 / 今天」；统计的月界在 `lib/stats.js`。
- 图片资源是脚本生成的二进制，不要手工改；改图请改 `scripts/gen-assets.py`。

## 分支 / 提交 / PR

- 分支 `feat/<scope>` 或 `fix/<scope>`；Conventional Commits；一个 PR 只做一件事，不做顺手重构。
- PR 必须写「怎么验证的」：命令 + 真实输出，或截图 / console 证据；空写「已测试」视为未完成。
- 自审 + CI 通过后 squash 合并；认证、`location` 裁剪、审批流三类改动 owner 保留 Approve 权。
- 合并后：后端改动需重新部署云函数，前端改动需在开发者工具重新编译/预览；自测至少跑云函数测试、`check-i18n`、相关 JS 语法。
