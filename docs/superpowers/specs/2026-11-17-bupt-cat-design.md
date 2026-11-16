# BUPT 校园猫 · 设计文档 v1.1

| | |
|---|---|
| 状态 | **待 owner 批准**（批准后需求冻结） |
| 日期 | 2026-11-17 |
| 变更 | v1.1 采纳独立审核意见 12 条（见 §8） |
| 范围 | COMP7506 Group Project：演示 2026-11-19，交付 2026-11-30 |
| 配套 | `PROJECT-HANDOFF.md`（历史决策与工时）、`CONTRIBUTING.md`（协作规范） |

**一句话**：北邮校园流浪猫的数字档案 + 轻社区——两个校区展示、多用户传图、审批与禁言、**活动地点仅管理员可见**、"返回喵星"纪念墙。

> **数据模型以本文 §5 为准**，`PROJECT-HANDOFF.md` §4 的 `coverUrl` + `photos: string[]` 是旧版本，已被本文的 `coverPhotoId` + `photos: Photo[]` 取代。

---

## 1. 目标与边界

### 1.1 为什么做

1. **校园共同体**：校园猫是共同记忆，学生有记录和纪念的需求。
2. **TNR 管理**：绝育 / 领养状态可查，比散落在群聊里的信息可靠。
3. **隐私保护**：喂猫点公开 = 虐猫风险，所以活动地点只给管理员看。这是本项目最核心的设计主张。

### 1.2 成功标准

- **11/19 演示**：§6 的 8 步脚本能连续走完，**除第 7 步外不需要人工输入数据**。
- **11/30 交付**：文档 + 视频 + 源码三件套。

### 1.3 非目标（本期明确不做）

- 真实 AI 问答（只留接口，见 §3.7）
- 多图轮播、评论点赞、消息通知、分享、找回密码
- 用户搜索、数据导出、多管理员协作编辑
- 照片审核 UI（字段与开关预留，v1 不启用，见 §3.3）

### 1.4 已知约束

| 约束 | 影响 |
|---|---|
| 只有 1 个微信号 | 必须有账号密码登录，否则演示不出"提交 → 审批"的双身份 |
| 微信 2022 后不能静默取真实昵称 | 用「头像昵称填写能力」，**用户主动填写**才算有昵称；未填则封面不显示浮层。基础库需 ≥ 2.21.2（仓库已设 3.18.0） |
| 主包 2MB | 所有图片走云存储，压缩到 ≤150KB |
| 免费云环境 | 配额 20 万次调用/月，未发布不收费；活动到 2026-12-31 |
| 3 天工期、单人 + AI | 砍单线见 §7 |

---

## 2. 角色与权限

### 2.1 角色

`user` < `admin` < `owner`。`owner` 全小程序唯一，存 `users.role`，**不硬编码 openid**（否则"移交"做不了）。

### 2.2 权限矩阵

| 操作 | 普通用户 | 管理员 | 总管理员 |
|---|---|---|---|
| 浏览列表 / 详情 / 纪念墙 | ✅ | ✅ | ✅ |
| 看活动地点 | ❌ | ✅ | ✅ |
| **填写 / 修改活动地点** | ❌ | ✅ | ✅ |
| 点赞（可多次） | ✅ | ✅ | ✅ |
| 评论 | ✅（未禁言） | ✅ | ✅ |
| 提交新猫 | ✅ → 待审 | ✅ 直接生效 | ✅ |
| 编辑猫信息 | ✅ → 待审 | ✅ 直接生效 | ✅ |
| 删除猫 | ❌ | ✅ | ✅ |
| 删评论 / 禁言用户 | ❌ | ✅ | ✅ |
| 审批 | ❌ | ✅ | ✅ |
| 加 / 解除管理员 | ❌ | ❌ | ✅ |
| 移交总管理员 | ❌ | ❌ | ✅ |
| 设置公示联系方式 | ❌ | ✅ | ✅ |
| 选封面 / 删图 | ❌ | ✅ | ✅ |

### 2.3 矩阵之外的五条规则

1. **移交后，原 owner 降为 `admin`**（不是打回普通用户）。
2. **管理员不能禁言管理员，也不能禁言 owner**；禁言只对普通用户生效。
3. **选封面、删图**归管理员 + owner（与"删评论"同级）。
4. **第一个登录的用户自动认领 owner**：写 `config/_id='app'` 的 `ownerClaimed=true` 与 `ownerOpenid`，此后永不自动认领。
5. owner 有一个**用户列表页**，点"设为管理员 / 解除"；第一版不做用户搜索。

### 2.4 判定位置

所有 ❌ 必须在**云函数里**判定。前端 `wx:if` 只负责不显示按钮，不是权限。

---

## 3. 功能规格

### 3.1 列表页

- **校区 tab**：西土城 / 沙河 / 纪念墙。纪念墙只放 `isInCatStar = true` 且 `deleted = false`。
- **搜索**：当前 tab 内按名字模糊匹配，边输边筛，**前端过滤**（数据量 ≤ 几十条）。
- **排序**：切换"赞最多 / 最新"，默认赞最多；同分按 `createdAt` 降序。
- **卡片**：封面 + 名字 + 点赞数 + 出生年月 + 绝育状态 + 领养状态 +（喵星灰标签）。
  - `isInCatStar = true`：封面 `filter: grayscale(1)`，显示灰色"返回喵星"标签，**不显示"待领养"**。
  - 封面**底部**半透明浮层显示拍摄者昵称；`uploaderNickname` 为 null 时**整个浮层不渲染**。
- 空态：无猫 → "这个校区还没有猫，去提交第一只吧"。

### 3.2 详情页

- **顶部大图** = 封面（与卡片同一张），带昵称浮层；喵星猫这张变黑白。
- **卡片上的全部字段**都要在详情页出现。
- 简介、活动地点（仅 admin/owner）、评论列表、评论输入框。
- **照片墙**：网格展示 `photos` 中 `status = approved` 的图，**彩色**，不受黑白影响。
- **喵星猫**：不显示"待领养"；点赞按钮置灰，点击提示"它已经回喵星了"。
- 管理员额外操作：设为封面、删图、编辑、删除猫。

### 3.3 传图

- 任意登录用户可给已有猫追加图片，**直接生效**（`status = 'approved'`）。
- **客户端直传**：`wx.cloud.uploadFile` → fileID → 调 `uploadPhoto` 只做**归属校验与元数据登记**（校验 fileID 前缀属于本环境；不接受任意字符串）。
- **压缩**：`wx.compressImage` 的 quality 从 80 起每次 -10 重试，至 ≤150KB 或 3 次失败；失败给可读提示，不静默。
- **审核开关（预留，不启用）**：`config.photoReviewRequired` 默认 `false`。为 `true` 时新图 `status='pending'`，仅上传者与管理员可见。**v1 不提供审核 UI**，开关保持 false；未来加 `approvePhoto` 即可，不改表结构。

### 3.4 提交与审批

- 普通用户提交新猫 → `status='pending'`；编辑已通过的猫 → 写 `pendingEdit`，不动主字段。
- **同名同校区已有 approved 猫时拒绝提交**，提示"已有同名猫，请到详情页追加照片"（返回 `CONFLICT`）。
- `pendingEdit` 结构：`{ fields, editBy, editAt }`，**只保留最新一份**（后写覆盖先写，v1 接受）。
- **审批通过用字段合并（`$set`）**，不整体替换；`location` 永远不会出现在 `pendingEdit` 里（普通用户无权填）。
- **驳回即清空 `pendingEdit`**，写 `rejectReason`；提交者在"我的"看到状态与理由。
- **列表只返回 `approved`**；待审/驳回只出现在"我的提交"与审批页。

### 3.5 登录 / 注册 / 绑定

**启动优先级（写死）**：

1. 本地 storage 有 `token` → 调 `getMe`；有效则直接进入，**不再静默登录**。
2. 无 token 或 token 失效 → 若上次是微信身份，静默登录（openid）；否则进登录页。
3. **退出登录 → 清 token → 进登录页**，由用户选「微信一键登录」或「账号密码登录」。这样才切得动身份。

- "我的"里可**给当前账号设账号密码**；也可**用账号密码登录后再绑微信**。
- 一个 `openid` 只能属于一个 user；绑定时若已属他人 → `CONFLICT`"该微信已绑定其他账号"。
- **永远只有一个 user 文档**：微信登录写 `openid`，账号密码写 `username + passwordHash`，"绑定"只是补字段，不做账号合并。
- 新增 action：`logout`；新增页面：`pages/login`。

### 3.6 用户管理（owner）

用户列表（`listUsers`）→ 设为管理员 / 解除 / 移交给某个管理员。移交后强制刷新当前用户信息（重新 `getMe`）。

### 3.7 AI（只留接口，本期不实现）

- 云函数 action：`aiAsk`。
- **`dataTools` 层**：`listCats` / `getCat` / `listComments` / `stats`，与前端**共用同一套 role 裁剪**——AI 拿到的是裁剪后的数据，`location` 对普通用户不可见。
- 前端：`api.aiAsk()` 封装 + 一个由 `config.aiEnabled = false` 控制的隐藏入口。
- 未配置 key 时返回 `AI_NOT_CONFIGURED`，不报 500。
- **实现期不得给 AI 单独开数据库直读通道。**

---

## 4. 架构

### 4.1 总览

```
小程序（原生 WXML/WXSS/JS）
   │ wx.cloud.callFunction('api', { action, token, payload })
   ▼
云函数 api（Node.js，单函数，action 路由）
   │ 鉴权中间件：token → user → role
   │ 数据层：cats / comments / likes / users / config
   ▼
云数据库（5 集合，全部"所有用户不可读写"）
云存储（图片，fileID）
```

### 4.2 前端

- 页面：`index`（列表/纪念墙）、`detail`、`submit`、`audit`、`me`、`users`、`login`。
- 不引第三方框架；design tokens（主色/中性色/圆角/间距/字号）落在 `app.wxss` 变量。
- 统一 `utils/api.js`（拼 action、带 token）+ `utils/errors.js`（code → 文案映射）。

### 4.3 云函数 `api`

- 单函数、`action` 字符串路由，鉴权/裁剪/错误处理只写一份。
- 统一返回：`{ ok: boolean, data?: any, code?: string, message?: string }`。
- **错误码清单（前端只按 code 分支）**：`UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `MUTED` / `VALIDATION` / `CONFLICT` / `AI_NOT_CONFIGURED`。

| 分组 | action |
|---|---|
| 认证 | `login` `logout` `register` `loginByPassword` `bindWechat` `setProfile` `getMe` |
| 猫 | `listCats` `getCat` `submitCat` `updateCat` `deleteCat` |
| 互动 | `like` `unlike` `addComment` `deleteComment` |
| 审批 | `listPending` `approve` `reject` `listMySubmissions` |
| 图片 | `uploadPhoto` `setCover` `deletePhoto` |
| 管理 | `listUsers` `muteUser` `setRole` `transferOwner` `updateContact` |
| 配置 | `getConfig` `updateConfig`（仅 owner） |
| AI | `aiAsk`（仅接口） |
| 开发 | `seed` `reset`（仅 owner 或本地调用） |

### 4.4 认证细节

- 微信：`cloud.getWXContext().OPENID`。
- 密码：`sha256(salt + password)`，salt 随机 16 hex。
- token：随机 32 hex 存 `users.sessionToken`，前端 storage；**不过期**（作业场景），失效统一返回 `UNAUTHORIZED`。
- 不用 sessions 表。

### 4.5 数据裁剪（白名单投影）

- `listCats` / `getCat` 对**非 admin** 返回的字段**白名单**：`_id name campus birthYear birthMonth intro photos(仅 approved) coverPhotoId isNeutered isAdopted isInCatStar personalityTags likeTotal status createdAt`。
- 非 admin 的返回体里**不得出现** `location`、`pendingEdit`、`rejectReason`、`photos[].uploaderId`。
- admin/owner 额外得到 `location`、`pendingEdit`、`rejectReason`。
- AI 复用同一函数，不另开通道。

### 4.6 图片与删除语义

- 封面解析顺序：`coverPhotoId` 指向且 `status=approved` 的图 → 最早一张 `approved` 图 → 内置占位图。
- **删图**：从 `photos` 移除；若删的正是 `coverPhotoId` → 置 `null`（自动回退）。
- **删猫 = 软删除**：`cats.deleted = true`；`listCats` / `getCat` 过滤；评论与点赞文档保留不级联（v1 接受，避免多表事务）。云存储文件不删（省时，文档注明）。
- 云存储权限：**所有用户可读，仅创建者可写**。

---

## 5. 数据模型

### 5.1 `users`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | |
| `openid` | string \| null | 唯一稀疏 |
| `username` | string \| null | 唯一稀疏，转小写 |
| `passwordHash` / `salt` | string \| null | |
| `nickname` | string | 默认 `铲屎官_xxxx` |
| `nicknameSet` | boolean | **true 才在封面显示昵称浮层** |
| `avatarUrl` | string | |
| `role` | `'user' \| 'admin' \| 'owner'` | |
| `mutedUntil` | number \| null | 禁言到期 ms |
| `contact` | object | `{ wechatOn, wechat, phoneOn, phone }` |
| `sessionToken` | string \| null | |
| `createdAt` | number | |

### 5.2 `cats`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | |
| `name` | string | |
| `campus` | `'xitucheng' \| 'shahe'` | |
| `birthYear` / `birthMonth` | number \| null | 只存年月，不存年龄 |
| `intro` | string | |
| `photos` | `Photo[]` | 见 5.3 |
| `coverPhotoId` | string \| null | 管理员指定；空则取最早 approved |
| `isNeutered` / `isAdopted` / `isInCatStar` | boolean | 三个独立布尔 |
| `personalityTags` | string[] | |
| `location` | string | **仅 admin/owner 可写、可读** |
| `likeTotal` | number | 冗余计数，列表排序用 |
| `status` | `'pending' \| 'approved' \| 'rejected'` | |
| `rejectReason` | string \| null | |
| `pendingEdit` | `{ fields, editBy, editAt } \| null` | 字段合并用 |
| `deleted` | boolean | 软删除 |
| `submittedBy` | string | userId |
| `createdAt` / `updatedAt` | number | |

### 5.3 `Photo`（`cats.photos[]` 的元素）

| 字段 | 类型 | 说明 |
|---|---|---|
| `photoId` | string | 随机 id |
| `fileId` | string | 云存储 fileID |
| `uploaderId` | string | |
| `uploaderNickname` | string \| null | **上传时快照**；上传者 `nicknameSet=false` 则为 null |
| `status` | `'approved' \| 'pending'` | 审核开关用（v1 恒 approved） |
| `createdAt` | number | |

### 5.4 `cat_likes`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | **`${userId}_${catId}`** 复合主键，天然去重 |
| `userId` / `catId` | string | |
| `count` | number | ≥0，减不到负数 |

### 5.5 `comments`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | |
| `catId` / `userId` | string | |
| `nickname` | string | 冗余快照 |
| `content` | string | ≤200 字 |
| `deleted` | boolean | 软删除 |
| `createdAt` | number | |

### 5.6 `config`（单文档，`_id = 'app'`）

| 字段 | 初始值 | 说明 |
|---|---|---|
| `ownerClaimed` | false | 首个登录者认领后置 true |
| `ownerOpenid` | null | 认领者 openid（仅审计，不用于判权） |
| `photoReviewRequired` | false | 传图审核开关（v1 不启用） |
| `aiEnabled` | false | AI 入口开关 |

只有 owner 能通过 `updateConfig` 修改；其余读取走 `getConfig`（不需要登录）。

### 5.7 索引

`users`: `openid`(unique,sparse) / `username`(unique,sparse) / `sessionToken`
`cats`: `campus+status+deleted` / `isInCatStar+status+deleted` / `likeTotal`(desc) / `createdAt`(desc) / `submittedBy`
`comments`: `catId+deleted+createdAt`
`cat_likes`: `catId`

### 5.8 集合权限

五个集合**全部**设为「所有用户不可读写」。云函数以管理员身份读写，不受该规则限制。这样即使有人拿到 envId 反编译，也读不到 `location`。

---

## 6. 验收：8 步演示脚本

前置：`seed` 灌入西土城 5 只、沙河 5 只（其中 2 只 `isInCatStar=true`），每只 2–3 条评论、`likeTotal` 已知。

| # | 操作 | 通过判据 |
|---|---|---|
| 1 | 打开小程序 | 静默微信登录，直接进列表，无登录页 |
| 2 | 切西土城 / 沙河 | 西土城 5 张卡、沙河 5 张；每张含名/赞数/出生年月/绝育/领养 |
| 3 | 搜索"橘" | 列表只剩名字含"橘"的猫（seed 里需有 ≥1 只） |
| 4 | 进详情 | 卡片字段全在 + 简介 + 评论 + 照片墙（彩色） |
| 5 | 切管理员看同一只猫 | 普通用户 `getCat` 返回体**不含 `location` 字段**（控制台打印为证）；管理员返回体含 `location` |
| 6 | 连点 3 次赞 | `likeTotal` 从 N → N+3；重进详情仍是 N+3 |
| 7 | 普通用户提交新猫 → 管理员审批 | 列表出现新猫；"我的"里状态从待审变通过 |
| 8 | 进纪念墙 | 封面黑白 + 灰色"返回喵星"标签；详情顶部图黑白，照片墙彩色 |

**验收方式**：模拟器 + 真机各走一遍，录屏留证。

---

## 7. 风险与砍单线

| 风险 | 应对 |
|---|---|
| 微信昵称拿不到 | 用户主动填写才算有昵称；未填不渲染浮层 |
| 演示现场网络差 | 提前传体验版 + 录一版备用视频 |
| 双身份切换卡住 | 演示前把两个账号各登录一次，确认能退出/切换 |
| 移交演示需要两个管理员 | 演示脚本里不强制演移交 |
| 免费环境到期 | 不发布上线；活动到 2026-12-31 |

**砍单线（从上往下砍，新增项已排入）**：

1. `photoReviewRequired` 开关（本来就 false，直接删代码分支）
2. AI `dataTools` 层（只留 `aiAsk` 空壳）
3. 排序切换（固定"赞最多"）
4. 移交
5. 禁言
6. 搜索

**永远不砍**：认证、`location` 服务端裁剪、审批闭环。

---

## 8. 变更记录

**v1.1（2026-11-17）** 采纳独立审核 12 条，主要修正：

1. 新增 `config` 集合，三个开关有了归属与读写 action。
2. 写死登录/切身份优先级，新增 `logout` 与 `pages/login`（原文档"永远静默登录"会让第 5/7 步演示失败）。
3. 明确 §5 覆盖 handoff 旧模型；补删除语义（猫软删、删图回退封面、不级联）。
4. 验收判据全部改成可客观判断（字段是否返回、起始数量、增量）。
5. `location` 写入权限限定为 admin/owner；投影改白名单，`pendingEdit` 一并裁剪。
6. 待审状态机闭合：`pendingEdit` 结构、字段合并、驳回清空、只列 approved、补 `listUsers`/`listMySubmissions`、同名去重。
7. 喵星猫待遇统一：不显示待领养、点赞置灰。
8. 图片直传与云函数职责划清；云存储权限写明。
9. 补错误码清单与各页空态。
10. 禁言接口签名固定（`days`，0=解禁）；token 失效路径写明。
11. 昵称改为"用户主动填写"，`nicknameSet` 控制浮层；压缩改为重试策略；基础库版本写明。
12. 砍单线纳入新增项。
