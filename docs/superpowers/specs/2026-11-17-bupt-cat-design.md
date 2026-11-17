# BUPT 校园猫 · 设计文档 v2.2

| | |
|---|---|
| 状态 | **待 owner 批准**（批准后需求冻结） |
| 日期 | 2026-11-17 |
| 变更 | v1.1 审核 12 条；v1.2 双语；v1.3 审核 8 条；v1.4 性别；v1.5 性别审核 6 条；v1.6 确认首版完整双语；v1.7 双语可验证性；v1.8 v2 功能；v1.9 照片墙/拍摄月份；v2.0 我的提交/审核中心；v2.1 照片槽位/删除提交；v2.2 上传性能优化（见 §8） |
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

- **11/19 演示**：§6 的 9 步脚本能连续走完，**除第 7 步外不需要人工输入数据**。
- **双语**：v1 同时交付简体中文与英文两套完整词典，可在运行中切换（见 §3.8）。
- **11/30 交付**：文档 + 视频 + 源码三件套。

### 1.3 非目标（本期明确不做）

- 真实 AI 问答（只留接口，见 §3.7）
- 多图轮播、评论点赞、消息通知、分享、找回密码
- 用户搜索、数据导出、多管理员协作编辑
- ~~照片审核 UI~~（2026-11-17 已启用，见 §3.3）
- **机器翻译**：猫名、简介、评论一律保持原文，不做翻译（见 §3.8）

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
| **修改（不含创建）猫的性别** | ❌ | ✅ | ✅ |
| 删除猫 | ❌ | ✅ | ✅ |
| 删评论 | 仅自己的 | 自己的 + 普通用户的 | 全部 |
| 禁言用户 | ❌ | ✅（仅普通用户） | ✅ |
| 审批（新提交 / 待审编辑 / 待审照片） | ❌ | ✅ | ✅ |
| 开启/关闭照片审核、AI 开关 | ❌ | ❌（只读可见） | ✅ |
| 加 / 解除管理员 | ❌ | ❌ | ✅ |
| 移交总管理员 | ❌ | ❌ | ✅ |
| 设置公示联系方式 | ❌ | ✅ | ✅ |
| 选封面 / 删图 | ❌ | ✅ | ✅ |
| 设置 / 修改自己的用户名密码 | ✅ | ✅ | ✅ |
| 绑定自己的微信（账号密码注册且未绑定） | ✅ | ✅ | ❌（已绑定） |
| 注销自己的账号 | ✅ | ✅ | ❌（禁止） |

### 2.3 矩阵之外的五条规则

1. **移交后，原 owner 降为 `admin`**（不是打回普通用户）。
2. **管理员不能禁言管理员，也不能禁言 owner**；禁言只对普通用户生效。
3. **选封面、删图**归管理员 + owner。
3.1 **评论删除权限（2026-11-17 收紧）**：本人可删自己的评论；`admin` 只能删**普通用户**的评论，**不能删其他 admin / owner 的评论**；`owner` 可删任何人的评论。服务端逐条按作者当前角色判定，无权限的评论不下发 `canDelete`，前端因此不显示删除按钮（`deleteComment` 同规则兜底）。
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
- **卡片**：封面 + 名字 + 点赞数 + 出生年月 + **性别图标** + 绝育状态 + 领养状态 +（喵星灰标签）。
  - 性别用 **♂ / ♀ 图标，只有图标没有文字**；`sex = null`（未识别）时**不显示**任何性别元素（不占位）。
  - 图标用内置 **PNG**（`assets/sex-male.png` / `sex-female.png`，48×48，@3x），尺寸进 design tokens；**不用 Unicode 字符**（部分机型会渲染成彩色 emoji 或方框）。
  - `isInCatStar = true`：封面 `filter: grayscale(1)`，显示灰色"返回喵星"标签，**不显示"待领养"**。
  - 封面**底部**半透明浮层显示拍摄者昵称；`uploaderNickname` 为 null 时**整个浮层不渲染**。
- 空态：无猫 → "这个校区还没有猫，去提交第一只吧"。

### 3.2 详情页

- **顶部大图** = 封面（与卡片同一张），带昵称浮层；喵星猫这张变黑白。
- **卡片上的全部字段**都要在详情页出现（含性别图标），另加**性格标签**（标签只在详情页显示，卡片不显示）。
- 简介、活动地点（仅 admin/owner）、评论列表、评论输入框。
- **照片墙**：网格展示 `photos` 中 `status = approved` 的图，**彩色**，不受黑白影响。
- **喵星猫**：不显示"待领养"；点赞按钮置灰，点击提示"它已经回喵星了"。
- 管理员额外操作：设为封面、删图、编辑、删除猫。

### 3.3 传图

- 任意登录用户可给已有猫追加图片，**直接生效**（`status = 'approved'`）。
- **客户端直传**：`wx.cloud.uploadFile` → fileID → 调 `uploadPhoto` 只做**归属校验与元数据登记**（校验 fileID 前缀属于本环境；不接受任意字符串）。
- **压缩**：`wx.compressImage` 的 quality 从 80 起每次 -10 重试，至 ≤150KB 或 3 次失败；失败给可读提示，不静默。
- **审核开关（已启用，仅约束普通用户）**：`config.photoReviewRequired` 为 `true` 时**普通用户**新图 `status='pending'`，仅上传者与管理员可见（上传者本人能看到自己的待审图并带「待审」角标，其他人看不到）。**admin / owner 上传直接 `approved`**，不受开关影响——管理员本身有审核权，不能自己审自己。
  - 开关**仅 owner 可改**；admin 在「用户管理 → 功能开关」只读可见（点击提示「仅创建者可修改」）。
  - 同理，admin / owner **提交新猫、编辑档案**都直接生效、不进待审队列（既有规则）；提交页给管理员的提示与 toast 也改为「直接生效」语义。
  - 待审照片进「审核中心 → 待审照片」，审核员可点开看大图后通过（`approvePhoto`，无封面时自动成为封面）或驳回（`rejectPhoto`，直接从档案移除）。任一审员处理完即从共享队列消失，其他审员无需再审。
- **提交新猫时可选填一张照片**：客户端压缩后直传云存储，`submitCat` 只登记 fileID（不合法/超过 5MB 直接拒）。照片随档案一起审：普通用户提交 → 图 `pending`；管理员提交 → 图 `approved`；**档案审批通过时，该档案的待审照片一并置 `approved` 并补封面**（否则通过后档案会「没有照片」）。

### 3.4 提交与审批

- 普通用户提交新猫 → `status='pending'`；编辑已通过的猫 → 写 `pendingEdit`，不动主字段。
- **同名同校区已有 approved 猫时拒绝提交**，返回 `{ code:'CONFLICT', msgKey:'err.cat.nameTaken' }`（"已有同名猫，请到详情页追加照片"）。
- `pendingEdit` 结构：`{ fields, editBy, editAt }`，**只保留最新一份**（后写覆盖先写，v1 接受）。
- **审批通过用字段合并（`$set`）**，不整体替换；`location` 永远不会出现在 `pendingEdit` 里（普通用户无权填）。
- **驳回即清空 `pendingEdit`**，写 `rejectReason`；提交者在"我的"看到状态与理由。
- **列表只返回 `approved`**；待审/驳回只出现在"我的提交"与审批页。
- **审核中心**（`pages/audit`）分三组：新提交 / 待审编辑 / 待审照片，组标题带数量角标，行内缩略图；**点任一行进「审核详情」页**（`pages/review`）看完整内容再审：
  - 新提交：完整表单字段（名字/校区/性别/出生年月/简介/性格/地点/绝育/领养/喵星）+ 照片（待审带角标）；
  - 待审编辑：「待审修改」区做 `旧 → 新` 对比，下面附「当前档案」全文；
  - 待审照片：大图 + 所属猫 + 上传者。**只收「已通过档案」的追加照片**；新提交档案自带的照片跟「新提交」一起审，不重复出现在这里（`approvePhoto` / `rejectPhoto` 对新提交档案返回 `CONFLICT err.audit.photoInPendingCat`）。
  - 通过/驳回为页内二次确认（驳回填原因），不弹系统框，便于自动化验证。
- **「我的」审核中心右侧红点**显示待审总数（`countPending` = 新提交 + 待审编辑 + 待审照片），审核后随下拉刷新/返回自动更新，全部审完红点消失。通知为应用内红点（微信订阅消息需模板 ID，非本期范围）。
- **性别**：创建时由提交者填写（**普通用户也可以**，可留空）；创建后只有 admin/owner 能改。服务端**静默剔除**非授权字段（不报错），未填一律写 `null`；前端用 `!cat.sex` 判空；被剔除的字段不在审批页展示。
- **状态位（2026-11-17 owner 调整）**：提交新猫时**普通用户也能直接填**「是否绝育 / 是否领养 / 返回喵星」（提交表单里就是可点开关）；提交后这些状态位仍只有 admin/owner 能改（普通用户的编辑只走 `pendingEdit` 且不含这三位）。`location` 仍仅管理员可填。
- **出生年月选填（所有角色）**：年/月两个选择器都有「不确定」选项（新建时默认「不确定」）；不填就写 `null`，详情页/卡片不显示出生行。服务端允许 `birthYear/birthMonth = null`；只有填了才做范围校验。

### 3.5 登录 / 注册 / 绑定

**启动优先级（写死）**：

1. 本地 storage 有 `token` → 调 `getMe`；有效则直接进入，**不再静默登录**。
2. 无 token 或 token 失效 → 若上次是微信身份，静默登录（openid）；否则进登录页。
3. **退出登录 → 清 token → 进登录页**，由用户选「微信一键登录」或「账号密码登录」。这样才切得动身份。

- "我的"里可**给当前账号设账号密码**；也可**用账号密码登录后再绑微信**。
- 一个 `openid` 只能属于一个 user；绑定时若已属他人 → `{ code:'CONFLICT', msgKey:'err.auth.wechatBound' }`。
- **永远只有一个 user 文档**：微信登录写 `openid`，账号密码写 `username + passwordHash`，"绑定"只是补字段，不做账号合并。
- 新增 action：`logout`；新增页面：`pages/login`。

**账号与密码（v1.7 补充，页面 `pages/credentials`）**

- "我的"里可给当前账号**设账号密码**；微信注册的账号由此获得账号密码登录能力（入口文案：未设过 →「设置用户名密码」，设过 →「用户名与密码」）。
- 用户名：3–20 位字母/数字/下划线，转小写，**全站唯一**；它是登录名，**设置后不可修改**（已设置再调 `setCredentials` → `CONFLICT err.account.usernameSet`）。
- 密码：6–64 位；设置/修改页每个密码输入框都有「显示/隐藏」切换（隐藏时显示圆点）。
- **改密码鉴权规则**：
  - 绑定了微信的账号：**免原密码**（微信身份已证明本人操作）；
  - 账号密码注册且**未绑定**微信的账号：**必须先输入原密码**校验（`VALIDATION err.account.oldPasswordWrong`）。
- **忘记密码**：登录页「忘记密码？」展开说明 + 「改用微信登录」。绑定过微信的账号可改用微信一键登录；未绑定微信的账号无法找回（真正的找回密码仍在 §1.3 非目标内）。
- **绑定约束**：一个 `openid` 只属于一个 user；账号一旦绑定过微信就不能换绑（`CONFLICT err.auth.wechatAlreadyBound`）；该 `openid` 已被他人绑定 → `CONFLICT err.auth.wechatBound`。
- **未绑定微信的账号**不能使用微信独有的能力：「我的」头像按钮降级为静态头像（提示「绑定微信后可设置微信头像」），昵称输入不用 `type="nickname"` 的微信快捷填写。
- **注销账号**：任何账号都可注销，**owner 禁止**（`FORBIDDEN err.account.ownerCannotDelete`）。注销语义：删除 `users` 文档（token 立即失效）+ 删除本人 `cat_likes` 并把对应猫的 `likeTotal` 扣回（不低于 0）+ 本人评论软删（`deleted=true`）+ 本人**待审**投稿撤回（软删）+ 已通过的档案保留但 `submittedBy` 置空。云存储头像文件不删（与删猫一致，v1 接受）。
- 新增 action：`setCredentials` `changePassword` `deleteAccount`。

### 3.6 用户管理（owner / admin）

用户列表（`listUsers`）→ 设为管理员 / 解除 / 移交给某个管理员（角色/移交仅 owner；admin 可禁言）。移交后强制刷新当前用户信息（重新 `getMe`）。

- 用户行展示（2026-11-17 owner 调整）：**昵称 → 微信号 → 用户名** 三行顺序。
  - 已绑定微信的账号：昵称下方显示「微信号：xxx」，再下方显示用户名；用户名后面**不再追加「微信」标签**。
  - 微信注册但没设用户名密码的账号：只显示昵称 + 微信号（不显示用户名行）。
  - 未绑定微信的账号：维持原样（只显示用户名）。
  - 「微信号」取值为该账号绑定的微信身份标识（`openid`）。小程序平台**拿不到用户的真实微信号**，这是唯一可得的微信标识，仅管理员接口（`listUsers`）下发，字段名 `wechatId`。

### 3.7 AI（只留接口，本期不实现）

- 云函数 action：`aiAsk`。
- **`dataTools` 层**：`listCats` / `getCat` / `listComments` / `stats`，与前端**共用同一套 role 裁剪**——AI 拿到的是裁剪后的数据，`location` 对普通用户不可见。
- 前端：`api.aiAsk()` 封装 + 一个由 `config.aiEnabled = false` 控制的隐藏入口。
- 未配置 key 时返回 `AI_NOT_CONFIGURED`，不报 500。
- **实现期不得给 AI 单独开数据库直读通道。**

### 3.8 多语言（简体中文 / English）

**只翻译"系统文案"，不翻译"用户内容"。**

> **v1 必须交付完整的中英两套词典**（owner 明确要求），不做"先中文、后英文"。`en` 词典不是占位、不允许回退到中文充数。

| 类别 | 处理 |
|---|---|
| 界面文案（tab、按钮、标题、空态、placeholder、错误提示） | 翻译。`i18n/zh-Hans.js` + `i18n/en.js` 两份 key-value，`utils/i18n.js` 提供 `t(key)` |
| 系统标签（已绝育 / 待领养 / 返回喵星）、校区名 | 翻译。`xitucheng` → 西土城 / Xitucheng |
| 性格标签 | **存枚举 key**（`gentle` `nervous` `friendly` `shy` `foodie`），显示时按语言映射；不存中文 |
| 性别图标（PNG） | 纯图形，**无需翻译** |
| 猫名、简介、评论、用户昵称 | **不翻译，原样显示**（用户生成内容） |

**切换入口**：全局自定义导航栏组件 `components/nav-bar`，右上角「中 / EN」小胶囊，位于微信胶囊按钮**左侧**。`app.json` 全局 `"navigationStyle": "custom"`，各页统一用该组件。

> 若 nav-bar 在 2 小时内未通过真机验证，允许降级为「系统导航栏 + 内容区右上角语言按钮」——**owner 已接受这个位置偏差**（仍在页面右上区域），切换逻辑与验收判据不变。

**导航栏规格（写死，避免各页各写一套）**：

- 高度 = `statusBarHeight + 44px`，其中导航内容区高度用 `wx.getMenuButtonBoundingClientRect()` 推导（`(rect.top - statusBarHeight) * 2 + rect.height`）。
- 标题单行、超出省略；每页必须传 `titleKey`（`app.json` 的 `navigationBarTitleText` 在 custom 下失效）。
- 返回箭头仅非首屏页面显示（`index` 不显示）。
- 语言胶囊固定在微信胶囊左侧的安全区，右侧插槽排在语言胶囊左边；小屏优先压缩标题，**不得**让语言胶囊与微信胶囊重叠。

**语言状态**：

1. 首次启动按系统语言：`wx.getAppBaseInfo().language` 以 `zh` 开头 → 简体中文，否则英文。
2. 用户切换后写 `storage.lang`，之后以 storage 为准。
3. `app.globalData.lang` 为唯一真源；每页实现 `refreshLang()` 重设全部文案。切换时执行 `getCurrentPages().forEach(p => p.refreshLang && p.refreshLang())`，保证当前页立即刷新。
4. 语言与账号无关：`logout` **只** `removeStorageSync('token')`，不清 `lang`。

**词典组织**：

- 扁平 key，`模块.用途`：`list.title`、`btn.submit`、`err.CONFLICT`。
- 支持 `{n}` 插值（如 `comment.count` → `{n} 条评论` / `{n} comments`）。
- **`zh-Hans` 为源语言**；`en` 缺 key 时回退中文，并 `console.error('[i18n] missing ' + key)`，同时累加到 `app.globalData.i18nMisses`（验收要求为 0）。
- **完整性由 CI 把关**：`scripts/check-i18n.js` 比对两份词典的 key 集合，`en` 必须是 `zh-Hans` 的超集，否则 CI 红（并入现有 syntax-check workflow）。**不允许靠"回退中文"蒙混。**
- "系统生成但看起来像用户内容"的文案也要翻：默认昵称 `铲屎官_xxxx` → `Keeper_xxxx`。

**性格标签对照（存 key，仅详情页显示）**：

| key | zh-Hans | en |
|---|---|---|
| `gentle` | 乖宝宝 | Gentle |
| `nervous` | 神经 | Jittery |
| `friendly` | 亲人 | Friendly |
| `shy` | 怕人 | Shy |
| `foodie` | 贪吃 | Foodie |

seed 数据与提交表单**必须使用 key**，不得写中文。

**不做**：英文下的中文内容排版特殊处理、RTL、第三种语言。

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
云数据库（7 集合，全部"所有用户不可读写"）
云存储（图片，fileID）
```

### 4.2 前端

- 页面：`index`（列表/纪念墙，含筛选器）、`stats`（数据看板，tab 中间）、`favorites`（我的收藏）、`detail`、`submit`、`audit`、`me`、`users`、`my`、`login`、`credentials`（账号密码）、`review`（审核详情）。
- 全局组件：`components/nav-bar`（自定义导航栏 + 语言切换）、`components/cat-card`（列表卡片，列表/纪念墙复用）。
- 不引第三方框架；design tokens（主色/中性色/圆角/间距/字号）落在 `app.wxss` 变量。
- 统一 `utils/api.js`（拼 action、带 token）+ `utils/errors.js`（code / msgKey → 文案）+ `utils/i18n.js`（语言与 `t()`）。
- **落地顺序**：P1 第一件事做 `nav-bar`，**只接 `index`**，在模拟器 + 真机各验一次状态栏与胶囊避让；通过后再推广到其余页。若 2 小时内未通过，降级为「系统导航栏 + 内容区右上角语言按钮」（owner 已接受的位置偏差，仍在页面右上区域，见 §3.8），此时尚未推广，返工成本为零。

### 4.3 云函数 `api`

- 单函数、`action` 字符串路由，鉴权/裁剪/错误处理只写一份。
- 统一返回：`{ ok: boolean, data?: any, code?: string, msgKey?: string, message?: string }`。
- **`message` 只用于服务端日志，前端不展示**。界面文案一律 `t(msgKey || 'err.' + code)`；`utils/errors.js` 只存 key，不存中文文案。
- **错误码清单（前端只按 code 分支）**：`UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `MUTED` / `VALIDATION` / `CONFLICT` / `AI_NOT_CONFIGURED`。

| 分组 | action |
|---|---|
| 认证 | `login` `logout` `register` `loginByPassword` `bindWechat` `setProfile` `getMe` |
| 账号 | `setCredentials` `changePassword` `deleteAccount` |
| 猫 | `listCats` `getCat` `submitCat` `updateCat` `deleteCat` |
| 互动 | `like` `unlike` `addComment` `deleteComment` `favorite` `unfavorite` `listFavorites` |
| 审批 | `listPending` `countPending` `approve` `reject` `approvePhoto` `rejectPhoto` `listMySubmissions` |
| 图片 | `uploadPhoto` `setCover` `deletePhoto` |
| 数据 | `getStats`（公开） `listCatOptions`（关系选择器） |
| 管理 | `listUsers` `muteUser` `setRole` `transferOwner` `updateContact` |
| 配置 | `getConfig` `updateConfig`（仅 owner） |
| AI | `aiAsk`（仅接口） `getAiSnapshot`（只读、脱敏） |
| 开发 | `seed` `reset` `ensureCollections`（仅 owner 或本地调用） |

### 4.4 认证细节

- 微信：`cloud.getWXContext().OPENID`。
- 密码：`sha256(salt + password)`，salt 随机 16 hex。
- token：随机 32 hex 存 `users.sessionToken`，前端 storage；**不过期**（作业场景），失效统一返回 `UNAUTHORIZED`。
- 不用 sessions 表。
- `user` 返回体新增 `hasWechat` / `hasPassword` / `username`（前端据此决定入口文案与改密码是否需要原密码）；**绝不返回** `openid` / `passwordHash` / `salt` / `sessionToken`。

### 4.5 数据裁剪（白名单投影）

- `listCats` / `getCat` 对**非 admin** 返回的字段**白名单**：`_id name campus birthYear birthMonth intro photos(仅 approved) coverPhotoId sex breed isNeutered isAdopted isMissing isInCatStar personalityTags likeTotal favoriteTotal status createdAt`。
- `getCat` 额外返回 `relations`（已通过猫的 `{catId,name,campus,sex,type,coverFileId}`，`type` 为当前猫视角的关系 key）；`listCats` 不返回关系。
- **新增任何展示字段，必须同时更新本节白名单**，否则普通用户永远看不到（第 2/4 步会直接挂）。
- 非 admin 的返回体里**不得出现** `location`、`pendingEdit`、`rejectReason`、`photos[].uploaderId`。
- **照片可见性**：`approved` 所有人可见；`pending` 仅管理员 + **上传者本人**可见（`projectCat(cat, role, viewerId)`），非上传者的普通用户拿不到别人的待审照片。
- admin/owner 额外得到 `location`、`pendingEdit`、`rejectReason`。
- AI 复用同一函数，不另开通道。

**可写字段白名单（服务端强制，`submitCat` / `updateCat` 共用同一份）**：

| 角色 / action | 允许写入 |
|---|---|
| 普通用户 `submitCat` | `name campus birthYear birthMonth intro personalityTags sex breed isNeutered isAdopted isMissing isInCatStar` + `relations`（`location` 仍剔除） |
| 普通用户 `updateCat` | `name campus birthYear birthMonth intro personalityTags breed`（`sex`、状态位、`relations` 剔除） |
| admin / owner | 上述 + `sex location isNeutered isAdopted isMissing isInCatStar` + `relations` |

`likeTotal` `favoriteTotal` `status` `photos` `coverPhotoId` `deleted` `submittedBy` **永远不接受客户端传入**。关系不通过 `pickWritable`，在 `submitCat`/`updateCat` 单独校验后写 `cat_relations`；普通用户 `pendingEdit` 不接受关系。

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
| `isMissing` | boolean | 失踪（灰色标签）；与 `isInCatStar` 互斥 |
| `breed` | string \| null | 品种 key（见 v2 PRD §3.1）；`null` = 未知，不展示 |
| `favoriteTotal` | number | 收藏数冗余计数，排序/展示用 |
| `adoptedAt` / `neuteredAt` / `missingAt` / `catStarAt` | number \| null | 状态变更时间，看板「本月」用；取消状态时清空 |
| `sex` | `'male' \| 'female' \| null` | ♂ / ♀ 图标；`null` = 未识别，不显示 |
| `personalityTags` | string[] | **枚举 key**（`gentle` 等），按语言映射显示 |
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
| `takenMonth` | string | `'YYYY-MM'` 拍摄月份（v2.2）；缺省/老数据按当前月兜底，不能晚于当前月 |
| `createdAt` | number | |

### 5.4 `cat_likes`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | **`${userId}_${catId}`** 复合主键，天然去重 |
| `userId` / `catId` | string | |
| `count` | number | ≥0，减不到负数 |

### 5.4.1 `cat_favorites`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | **`${userId}_${catId}`** 复合主键，天然去重 |
| `userId` / `catId` | string | |
| `createdAt` | number | |

收藏是布尔关系，一人一猫一条；`cats.favoriteTotal` 冗余计数（原子 inc + 负数兜底）。

### 5.4.2 `cat_relations`

| 字段 | 类型 | 说明 |
|---|---|---|
| `_id` | string | **`${aId}_${bId}`**，`aId < bId` |
| `aId` / `bId` | string | 两端猫 id（字典序） |
| `type` | string | `bId` 相对 `aId` 的关系 key：`friend/mother/father/son/daughter/child`（aId 页面展示） |
| `inverseType` | string \| null | `aId` 相对 `bId` 的角色（bId 页面展示）；旧文档可缺省，读取时按 `inverse(type, sex(aId))` 兜底 |
| `createdBy` | string | userId |
| `createdAt` / `updatedAt` | number | |

只存一份规范关系，读详情时按视角推导另一端；一对猫最多一条，编辑覆盖。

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
| `photoReviewRequired` | false | 传图审核开关（仅 owner 可改，admin 只读可见） |
| `aiEnabled` | false | AI 入口开关 |

只有 owner 能通过 `updateConfig` 修改；其余读取走 `getConfig`（不需要登录）。

### 5.7 索引

`users`: `openid`(unique,sparse) / `username`(unique,sparse) / `sessionToken`
`cats`: `campus+status+deleted` / `isInCatStar+status+deleted` / `likeTotal`(desc) / `createdAt`(desc) / `submittedBy`
`comments`: `catId+deleted+createdAt`
`cat_likes`: `catId`
`cat_favorites`: `userId+createdAt` / `catId`
`cat_relations`: `aId` / `bId`

### 5.8 集合权限

七个集合（`users` `cats` `cat_likes` `cat_favorites` `cat_relations` `comments` `config`）**全部**设为「所有用户不可读写」。云函数以管理员身份读写，不受该规则限制。这样即使有人拿到 envId 反编译，也读不到 `location`。

---

## 6. 验收：9 步演示脚本

前置：`seed` 灌入西土城 5 只、沙河 5 只（其中 2 只 `isInCatStar=true`），每只 2–3 条评论、`likeTotal` 已知。**9 只填 `sex`，沙河留 1 只 `sex=null`** 专门验"不显示也不占位"。

| # | 操作 | 通过判据 |
|---|---|---|
| 1 | 打开小程序 | 静默微信登录，直接进列表，无登录页 |
| 2 | 切西土城 / 沙河 | 西土城 5 张、沙河 5 张；9 张有性别图标，沙河 `sex=null` 那张**无图标且不占位**；每张含名/赞数/出生年月/绝育/领养 |
| 3 | 搜索"橘" | 列表只剩名字含"橘"的猫（seed 里需有 ≥1 只） |
| 4 | 进详情 | 卡片字段全在（含性别图标）+ 简介 + 评论 + 照片墙（彩色） |
| 5 | 切管理员看同一只猫 | 普通用户 `getCat` 返回体**不含 `location` 字段**（控制台打印为证）；管理员返回体含 `location` |
| 6 | 连点 3 次赞 | `likeTotal` 从 N → N+3；重进详情仍是 N+3 |
| 7 | 普通用户提交新猫 → 管理员审批 | 列表出现新猫；"我的"里状态从待审变通过 |
| 8 | 进纪念墙 | 封面黑白 + 灰色"返回喵星"标签；详情顶部图黑白，照片墙彩色 |
| 9 | 点页面右上角语言按钮切「EN」，逐页抽查 | 列表 tab、详情按钮、审批空态各 1 条；5 个性格标签；1 条 `{n}` 插值；7 个错误码各触发 1 次（开发者工具构造）——**全部为英文**；`app.globalData.i18nMisses.length === 0`；切回「中」恢复 |

**第 9 步的用户内容判据**：切换语言前后取**同一只猫名**与**同一条评论**，字符串必须全等（用 `JSON.stringify` 比对），证明没有被翻译或改写。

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

**工时口径（v1.7）**：

| 口径 | 估算 | 说明 |
|---|---|---|
| **可演示 v1**（9 步走完，含 **120 条完整英文词典**） | **≈18h** | 不含移交、禁言、照片审核 |
| 完整（v1 + 移交 + 禁言 + 英文排版打磨） | ≈26h | |
| 可用工时 | ≈22h | 10 + 10 + 2 |

**i18n 单列 ≈3h**：文案抽取替换 2h、完整性校验 0.5h、英文排版 0.5h。

**结论**：可演示 v1 余量约 **4h**；全做完不够。**11/18 20:00 若第 7 步还没通，立即启动砍单线。**

**砍单线（从上往下砍，新增项已排入）**：

1. `photoReviewRequired` 开关（本来就 false，直接删代码分支）
2. AI `dataTools` 层（只留 `aiAsk` 空壳）
3. 移交
4. 禁言
5. 搜索（砍掉后第 3 步跳过，改用"列表加载成功 + 两个校区卡片数正确"的冒烟项替代，验收等第相应减一）
6. 排序切换（固定"赞最多"）
7. 英文**验收**降级为冒烟（只抽列表/详情/审批 3 页），**词典本身不砍**（v1 双语是硬要求）

**永远不砍**：认证、`location` 服务端裁剪、审批闭环、**nav-bar 的胶囊避让**（允许降级为"系统导航栏 + 内容区右上角按钮"，但语言按钮必须仍在页面右上区域）。

---

## 8. 变更记录

**v2.2（2026-11-17，owner 反馈）** 重新提交/上传照片性能优化（详见 `docs/PRD-v2.md` v2.5）：

1. `utils/image.js` 逐级压缩：提交单张 ≤1280px / 目标 250KB / 硬上限 700KB；批量 ≤1600px / 350KB / 800KB；质量与长边逐级下调，命中目标即停。
2. 选图后立即后台压缩上传（`pages/submit`），预览下显示阶段状态；提交时只等剩余部分；删除/换图/退出页面清理未提交的已上传文件。
3. 新增 `utils/async.js`（超时/并发）、`utils/upload.js`（上传超时兜底）；`utils/api.js` 20s 调用超时；`app.js` 启动静默 `ping` 预热；`pages/photo-upload` 3 路并发上传；`submitCat` 查重与关系校验并行；关系未改动不再回传 `relations`。

**v2.1（2026-11-17，owner 需求）** 待审提交照片槽位与提交删除（详见 `docs/PRD-v2.md` v2.4）：

1. 待审新猫只有**一个照片槽位**（最多 1 张）：有原图只能点图更换（保持同 `photoId`）或删除；**删光原图后重新出现添加入口**；保留原图又追加新图仍拒绝（`err.photo.replaceOnly`）。
2. 新增 action `deleteMySubmission`：待审/被驳回新猫整条删除（清关系/收藏/照片文件）；待审编辑只撤回 `pendingEdit`；待审照片只删该张；已通过不可删。`getMySubmission` / `listMySubmissions` 下发 `canDelete`。
3. 客户端新增 `utils/photo-edit.js`（`photoEditState` / `photoSubmitParams`）；`pages/my` 行内删除、`pages/my-submission` 删除提交，均二次确认。

**v2.0（2026-11-17，owner 需求）** 我的提交与审核中心：

1. 新增 `getMySubmission` / `updateMySubmission` / `replaceMyPendingPhoto`；`listMySubmissions` / `listPending` 增加扁平 `items`。
2. 我的提交混排新猫/照片/待审编辑，支持搜索、类型/状态筛选；待审内容可查看并编辑重新提交（同一条审核）；待审照片同 photoId 替换。
3. 审核中心改为扁平列表，带类型徽标，支持关键词、审核类型、提交用户筛选。
4. 移除「初始化新集合」UI，部署前由开发执行 `ensureCollections`。

**v1.9（2026-11-17，owner 需求）** 照片墙与拍摄月份（详见 `docs/PRD-v2.md` v2.2）：

1. `Photo` 增加 `takenMonth: 'YYYY-MM'`，缺省/老数据按当前月兜底，不能晚于当前月。
2. 详情页照片墙最多 3 行（管理员 2 列/普通用户 3 列），超出显示「展开全部 N 张」，进入新页面 `pages/gallery`。
3. 照片墙页按月份从今到过去分组（标题「2026年11月」），月份多选筛选，照片可放大；管理员可长按/「⋯」管理照片。
4. 新增 `pages/photo-upload` 独立上传页：选拍摄月份 + 最多 9 张 + 上传结果后返回；新建猫上传可选拍摄月份（同批共用，默认本月）；管理员审核可见。
5. 新增 owner-only 幂等迁移 action `backfillPhotoMonths`，存量照片补当前月。

**v1.8（2026-11-18，owner 需求）** 新增 v2 功能（详见 `docs/PRD-v2.md`）：

1. `cats` 增加 `breed`（40 项品种，未知为 null）、`isMissing`、`favoriteTotal`、`adoptedAt/neuteredAt/missingAt/catStarAt`；`isMissing` 与 `isInCatStar` 互斥。
2. 新增 `cat_favorites`、`cat_relations` 两个集合；收藏数冗余到 `cats.favoriteTotal`；关系只存规范关系、读时双向推导（父母/孩子按性别自动映射）。
3. 新增 action：`favorite` `unfavorite` `listFavorites` `listCatOptions` `getStats` `getAiSnapshot` `ensureCollections`。
4. 列表页新增性别/品种/绝育/领养筛选；用户管理新增昵称/用户名/微信号搜索 + 角色筛选。
5. 底部 tabBar 改为 首页 / 数据 / 我的；新增数据看板与「我的收藏」页。
6. 新增只读脱敏 `getAiSnapshot` 供后续 AI 取数；`aiAsk` 仍为占位。
7. 种子数据补品种、失踪、时间戳与示例关系；部署后需 owner 初始化两个新集合，权限仍为「所有用户不可读写」。

**v1.7 修订（2026-11-17，owner 决定）** 本期不提供「普通用户编辑已通过档案」的前端入口：详情页「编辑档案」仅管理员可见；服务端恢复为只有提交者可以通过接口提交待审编辑（与 v1.6 及之前实现一致）。§2.2 矩阵中「编辑猫信息 / 普通用户 ✅ → 待审」本期不交付前端入口。


**v1.7（2026-11-17）** 让"完整双语"可被验证：

1. 工时表去掉"全量词典只在 26h 档"的暗示，v1 = 18h 且明确含 120 条完整英文词典；i18n 单列 3h。
2. 新增 `scripts/check-i18n.js`（CI 比对 key 集合，缺 key 即红）与 `app.globalData.i18nMisses`。
3. 第 9 步判据加硬性 `i18nMisses.length === 0`，覆盖 5 个性格标签、1 个 `{n}` 插值、7 个错误码。
4. 明确 nav-bar 降级时语言按钮仍在页面右上，属 owner 接受的位置偏差；`永远不砍` 改为"胶囊避让逻辑"。

**v1.6（2026-11-17）** owner 确认**第一版就要完整双语**：§1.2 与 §3.8 明确两套词典都必须完整交付；砍单线移除"词典只翻核心 30 条"，改为仅降级英文**验收**范围。

**v1.5（2026-11-17）** 性别字段第三轮审核修正：`sex` 补进 §4.5 非 admin 白名单；矩阵改为"修改（不含创建）"；新增**服务端可写字段白名单**（堵住客户端塞 `location`/`sex` 的路径）；seed 留 1 只 `sex=null`；图标定为 PNG 而非 Unicode；剔除规则与判空写法写死。

**v1.4（2026-11-17）** 新增性别的 ♂ / ♀ 图标：`cats.sex` 字段、卡片与详情展示、创建时可填可不填、**仅 admin/owner 可改**（普通用户 `pendingEdit` 剔除该字段）、无需翻译。

**v1.3（2026-11-17）** 第二轮审核后修正：

1. 错误文案单一来源：云函数回 `code` + `msgKey`，前端 `t()`，`message` 仅日志。
2. 导航栏语义写死（高度推导、标题 key、返回箭头、胶囊避让），并前置到 P1 第一件事。
3. 语言刷新机制写死（`globalData.lang` + `refreshLang()` + `getCurrentPages()`），`logout` 不清 `lang`。
4. 性格标签显示位置定为**仅详情页**，补 5 个 key 的中英对照，seed 必须用 key。
5. 第 9 步改为逐页抽查 + 触发器，补"用户内容字符串全等"判据；CONTRIBUTING 的 8/9 步口径统一。
6. 词典规则：扁平 key、`{n}` 插值、缺 key 回退中文并 warn。
7. 工时口径改成分档（可演示 16h / 完整 26h / 可用 22h），砍单线重排。

**v1.2（2026-11-17）** 新增多语言：

1. 新增 §3.8：简体中文 / English，右上角「中 / EN」切换。
2. 翻译边界：系统文案与枚举标签翻译；**猫名、简介、评论不翻译**。
3. 性格标签改存枚举 key，不存中文。
4. 新增全局 `components/nav-bar`，`navigationStyle: custom`，语言按钮避开微信胶囊。
5. 验收从 8 步变 9 步（第 9 步验语言切换）。
6. 砍单线新增双语降级项；工时 +2h。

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
