# BUPT 校园猫 v2 PRD / 开发计划 / 测试验收

- 版本：v2.14.0（AI 功能）
- 日期：2026-11-19（v2.14.0 新增只读 AI 助手：HTTP 云函数 `ai-http` + SSE 流式、第 4 个 tab、多会话、上下文压缩、联网搜索；完整需求/架构/评测/计划见 `docs/ai/`。原 v2.13.6 点赞数据治理与第二轮复查：种子猫不再预置虚假 likeTotal，新增 owner-only reconcileLikes / reconcileFavorites / cleanupDeletedCatComments；deleteCat 级联清点赞/收藏/评论并归零计数；deleteAccount 撤回本人 pending/rejected 照片、按实际删除结果原子回补点赞/收藏；like/unlike、favorite/unfavorite 两笔写失败补偿；updateCat 并发同名写后复查；reconcile 二次确认读失败 fail-closed；fetchAll 固定 _id 排序；客户端首页静默登录只在 UNAUTHORIZED 时换号、首页错误态/点赞刷新竞态、详情/收藏页并发与昵称 i18n、预览下标、编辑页下拉刷新丢修改确认等；v2.13.4 全项目复查修复：并发审核同名 TOCTOU、管理员编辑并发丢字段、注销 rejected 提交级联、照片删除幂等/数量上限、读侧状态位归一、INTERNAL 错误码、i18n 动态 key 门禁；客户端我的提交刷新/超时重试/照片版本冲突处理、管理员编辑加载门禁、关系弹层竞态、审核/列表/详情错误重试、删除文案与预览下标；v2.13.3 服务端审计修复：云文件删除前引用校验（F1）、照片并发版本 CAS（F2）、历史多照片收敛（F3）、replaceMyPendingPhoto 旧文件清理/投影/错误码（F4/F6/F7）、撤回幂等与并发编辑文件清理（F5/F13）、列表 >100 分页（F9）、keepPhotoIds 类型校验（F10）、失败上传清理（F11）、封面只指已通过照片（F12）；v2.13.2「我的提交」照片移除修复：换图预览中点「移除」现在会连被替换的原照片一起删掉，槽位回到「+ 选择照片」初始入口，不再出现「删掉新图后旧图又露出来」；同轮修复编辑页加载竞态/加载失败可提交/下拉刷新用错接口/退出不清理未提交上传/上传文案不更新/切语言月份标签不刷新等客户端逻辑问题（见 §3.13）；v2.13.1 并发取消赞修复：`unlike` 改为条件自减（CAS），只有真正减成功才扣 `likeTotal`，修复同一用户快速连点两次「取消赞」时个人计数归零但总数永久虚高的 bug；v2.13 性格标签扩展：5 → 12，新增「粘人 / 高冷 / 怕人 / 活泼 / 慵懒 / 好奇 / 会凶」，保留原 5 个 key，每只猫最多选 4 个；同一版本修复代码审计发现的并发删除、封面回退、状态位类型、改名查重、切语言勾选丢失等问题（见 §3.12）；v2.12 移除「待审编辑」审核流程：普通用户不再能对已通过猫提交待审修改，审核中心/我的提交只剩「添加新猫 / 添加照片」两类，`updateCat` 改为仅管理员；v2.11 未登录入口收紧：「我的」未登录改标题「登录」且隐藏底部 tabBar，登录页未登录隐藏返回箭头与 tabBar，登录后恢复；v2.10 详情页「查看全部」按钮常显 + 照片墙管理员批量删除（选择模式/全选/确认删除，普通用户仍不可删）；v2.9 并发写照片数据修复：上传改原子追加 + 照片写路径乐观锁，修复「一次上传 9 张只落库 8 张」；v2.8 我的提交照片状态只保留「待审核/已审核」两态：还有未审核照片 → 待审核，全部审完 → 已审核，审核完成的批量上传仍保留在列表；v2.7 我的提交照片分组：同一次上传合成一条提交，点开看每张「已通过/已驳回/待审」状态，未通过可多选删除、有已通过不能整组删；v2.6 审核修复：待审照片仅上传者可见、一次提交多张照片批量审核、审核/我的提交筛选 chips 高亮与切换修复、审核详情上传者昵称取真实上传者；v2.5 性能优化：重新提交/上传照片逐级压缩 + 选图后台上传 + 批量并发上传 + 全链路超时兜底 + 启动预热；v2.4 增补：待审提交照片单槽位「删光可重选」、提交者可删除待审/被驳回提交；v2.3 增补：我的提交查看/编辑/重新提交、审核中心扁平搜索筛选、集合初始化改为部署前自动完成）
- 状态：v2.0–v2.13.6 已完成并合入；v2.14.0 AI 功能开发/评测完成，生产代码与空 AI 基础设施已整合（旧业务数据未迁移），待 owner 真机验收（未上传新体验版）
- 范围：品种、猫际关系、失踪标签、筛选器、用户搜索/筛选、数据看板、收藏（含纪念墙/搜索/筛选/排序）、照片墙与拍摄月份、我的提交与审核中心、只读 AI 助手（第 4 个 tab、多会话、SSE 流式、上下文压缩、联网搜索；详见 `docs/ai/`）
- 基线：设计文档 v1.7；现有 203 条单测、i18n 308 key

## 1. 目标与成功标准

2026-11-19 演示使用体验版 1.0.7；AI 作为独立功能在开发环境完成开发与评测，owner 真机验收后再决定是否发布。成功标准：

1. 新功能在微信开发者工具全部走通，中英双语完整。
2. 现有 203 条单测不回归，新增逻辑有单测覆盖（目标 ≥260）。
3. 云函数部署后体验版可用；新集合权限、索引、初始化流程验证通过。
4. 验收记录与截图归档到 `docs/demo/acceptance.md`。

**非目标**：AI 不做写操作、不接本地模型、不做多模态/RAG、不做 app 内 AI 配置入口；不改变「普通用户不能编辑任意已通过档案」；不做列表分页（沿用 100 条上限）；不迁移历史领养/绝育/失踪时间；不接真实微信号（仍用 openid）。

## 2. 已确认决策

1. 品种清单 **40 项**：田园 14 + 常见品种 24 + 混血 1 + 未知 1。
2. 看板「性别比例」「品种分布」按 **全部已通过猫**（含失踪/喵星）统计。
3. 关系逆推默认 **按对方性别**：公→爸爸、母→妈妈、未知→妈妈，可再手动改。
4. **新建猫时所有人**可填品种和关系；已通过档案的修改仍只有管理员能改。

## 3. 功能需求

### 3.1 品种（F26）

- 新建/编辑表单新增「品种」选择器，不是输入框；两级选择：大类（中华田园猫 / 常见品种猫 / 混血 / 未知）→ 具体品种。
- 可选项（存 key，客户端翻译）：

| 组 | key = 中文 |
|---|---|
| 田园（14） | lihua=狸花猫；liwhite=狸白；orange=橘猫；orange_white=橘白；calico=三花；caili=彩狸；tortoiseshell=玳瑁；tortie_white=玳瑁加白；tuxedo=奶牛；black=黑猫；white=白猫；lion=山东狮子猫；jianzhou=四川简州猫；sparrow=雀猫（麻猫） |
| 品种（24） | british_blue=英短·蓝猫；british_blue_white=英短·蓝白；british_silver=英短·银渐层；british_gold=英短·金渐层；american_tabby=美短·虎斑；american_cheese=美短·起司；ragdoll=布偶；siamese=暹罗；exotic=加菲（异国短毛）；persian=波斯；chinchilla=金吉拉；maine_coon=缅因；scottish_fold=苏格兰折耳；russian_blue=俄罗斯蓝猫；bombay=孟买；bengal=孟加拉豹猫；abyssinian=阿比西尼亚；devon_rex=德文卷毛；sphynx=斯芬克斯无毛；munchkin=曼基康矮脚；norwegian=挪威森林；birman=伯曼；turkish_angora=土耳其安哥拉；himalayan=喜马拉雅 |
| 其他 | mixed=混血（串串）；未知 = null |

- 「未知」存 `null`，任何界面都不展示品种；「混血」正常展示。
- 列表卡/详情页：品种显示在**性别右侧**，与绝育/领养一致做成浅绿底标签（深绿字、可读性优先），与名字/性别/其他信息留出间距；未知不显示。
- 品种分布只统计有猫的品种，未知不算。

### 3.2 猫际关系（F27/F28）

- 6 种类型：`friend` 朋友、`mother` 妈妈、`father` 爸爸、`son` 儿子、`daughter` 女儿、`child` 孩子（仅对方性别未知时可选）。
- 权限：新建猫时所有人可填；已通过档案的编辑仅管理员（沿用现有编辑入口）。
- 一对猫只保留一条关系，重复编辑覆盖；不能选自己；只能选已通过、未删除的猫（含失踪/喵星）；允许跨校区。
- 编辑弹层：关系类型 + 校区筛选（默认跟表单校区，可切「全部」）+ 猫列表（圆头像/名字/校区）；点猫按对方性别给出可选关系；已有关系点开可改类型或删除。
- 详情页位置：出没地点下面、照片上面；每个关系一张竖排小卡：圆头像 / 名字（深色稍大）/ 关系（灰色稍小）；flex 自动换行，文字允许换行；点卡片跳对应猫详情；无关系不显示该模块。
- 逆推规则（只存一份规范关系，两个方向自动推导）：
  - A 是 B 的爸爸/妈妈 → B 页面显示 A 是「孩子」；B 性别已知则精确为儿子/女儿。
  - A 是 B 的儿子/女儿/孩子 → B 页面显示 A 是「妈妈/爸爸」（按 B 性别，未知默认妈妈），可再编辑。
  - 朋友双向一致。
  - 性别变化后推导角色自动跟着变。
- 类型与性别校验：公猫不能选「妈妈/女儿」，母猫不能选「爸爸/儿子」，「孩子」仅性别未知；服务端同校验。

### 3.3 失踪标签（F29）

- 表单新增「失踪」开关；新建所有人可填，编辑仅管理员（与绝育/领养/喵星一致）。
- 灰色标签，和绝育/领养同一行；`isMissing=false` 完全不显示。
- 互斥：失踪与返回喵星不能同时 true。客户端勾一个自动取消另一个并提示；服务端两个都 true → `VALIDATION err.cat.missingAndStar`。
- 领养与失踪、领养与喵星可同时成立：领养标签对喵星猫也显示。
- 失踪猫仍在校区列表/详情（带灰色标签）；看板「现存」排除它。

### 3.4 筛选器（F30 / F46）

- 首页搜索框旁「筛选」按钮，打开底部面板，共 **6 组**：性别（公/母/未识别）、品种（40 项按大类分组 + 未知）、绝育（已/未）、领养（已/未）、**失踪（已/未）**、**返回喵星（已/未）**。
- 组内多选 OR、组间 AND，再与校区 tab、名字搜索叠加；按钮显示已选条件数红点。
- 客户端即时过滤已加载列表（与现有搜索同一套 `applyFilter`），不额外请求；「重置」清空，「完成」收起；无结果显示「没有符合条件的猫」。
- 筛选状态在切 tab、切排序、切语言时保留。
- **收藏页使用同一套面板与纯函数**（`utils/filter.js`、`utils/filter-panel.js`、`utils/cat-list.js`），新增筛选项不会出现两页行为不一致。

### 3.5 用户管理搜索与筛选（F31/F32）

- 用户管理页顶部新增搜索框 + 角色 chips（全部/总管理员/管理员/普通用户）。
- 关键字实时匹配昵称、用户名、微信号（当前为 openid），不区分大小写；边输入边过滤，边删边恢复。
- 角色筛选与关键字叠加；无结果显示空态；配置卡片、禁言/任命/移交逻辑不变。

### 3.6 数据看板（F33–F38）

- 底部 tabBar：**首页 / 数据 / 我的**，数据页在中间。
- 顶部范围：全校 / 西土城 / 沙河，作用于全部模块。
- 统计基础：`status=approved`、`deleted=false`，含失踪/喵星，不含待审/驳回。
- 模块：
  1. **概览**：总数、现存（总数 − 失踪 − 喵星）、领养、失踪、喵星；领养与失踪/喵星可重叠计数。
  2. **绝育**：已绝育/全部（浅绿条）、已绝育/现存（深绿条，排除失踪+喵星）；条上 `n/总数`，条下右侧百分比。
  3. **领养**：领养数/总数（蓝色条），样式同绝育。
  4. **性别比例**：公/母/未知图标 + 数量（黑色）+ 占比（灰色、小一号）。
  5. **本月数据**：新增、领养、绝育、失踪、喵星 5 项，按各自时间戳在 Asia/Shanghai 自然月。
  6. **品种分布**：只显示数量 >0 的品种，按数量降序；未知不显示；每项品种名下面跟数量。
- 新增时间字段：`adoptedAt / neuteredAt / missingAt / catStarAt`；勾选写入当时时间，取消清空，重新勾选写新时间。
- 旧数据无时间戳：本月只统计上线后的变化；种子数据补几条保证演示有数。
- 颜色：浅绿 `#A8D5BA`、深绿 `#2F6B4F`、蓝 `#3C6E9F`；百分比取整，0 分母显示 0%。
- 看板公开，无需登录；失败可重试。

### 3.7 收藏（F39–F41 / F46–F48）

- 登录后可用；未登录点收藏跳登录页（与点赞一致）。
- 星形按钮在点赞右侧，列表卡和详情页都有；同时显示收藏数。
- 空心 → 实心（+1）；实心 → 空心（−1）；以服务端返回为准，连点只应用最后一次响应。
- 「我的」新增「我的收藏」入口；收藏页顶部「已收藏 N 只猫」（全部校区有效收藏数）；**西土城 / 沙河 / 纪念墙** 三个 tab；卡片与首页一致；点卡片进同一详情页。
- **纪念墙**：收藏页切到「纪念墙」时只显示 `isInCatStar=true` 的收藏猫（灰卡 + 「返回喵星」角标）；空态「纪念墙上还没有猫咪」。
- **搜索 / 筛选 / 排序与首页完全一致**：搜索按名字实时过滤；筛选面板 6 组复用同一套选项；排序在「赞最多 / 最新」间切换（服务端 `listFavorites` 新增 `sort` 入参，与 `listCats` 同口径）；搜索词、筛选、排序、tab 在切页/切语言后保留。
- 详情页取消收藏后返回，列表刷新即消失；未返回前可再点回；列表页取消立即消失。
- 数据：新集合 `cat_favorites`，`_id = userId_catId` 去重；`cats.favoriteTotal` 冗余计数，原子增减 + 负数兜底。
- 只允许收藏 approved 且未删除的猫；喵星猫也可收藏。

### 3.8 只读 AI 助手（F42 / F71–F72，正式需求）

完整需求、架构、评测与开发计划见 [`docs/ai/`](ai/README.md)（01 需求 / 02 架构 / 03 评测 / 04 开发计划 / 05 M0 实测）。摘要：

- **入口**：底部 tabBar 第 4 个 tab「AI」（首页/数据/AI/我的）；AI 常开、无关闭开关；未登录（无有效 token）时 tabBar 收起，AI/数据 tab 与深链一律 `reLaunch` 登录页。
- **后端**：新增 HTTP 云函数 `cloudfunctions/ai-http`（Nodejs20.19，SSE 真流式）；现有 `api` 运行行为不变，仅 `deleteAccount` 增加一次 AI 数据级联清理（R8）。业务数据只经现有只读 action 获取，并在 `ai-http/data.js` 二次白名单裁剪后进 prompt。
- **只读边界**：AI 无任何写工具；禁止 `location`、用户信息、他人收藏/点赞、提交审核数据、照片文件/上传者；管理员/owner 提问不放大可见范围。
- **能力**：猫档案/两校区/纪念墙/看板统计/关系/公开评论（无昵称）/照片统计/本人收藏点赞；需要时联网搜索并附来源；拒答隐私、写操作与越权请求。
- **会话**：服务端 `ai_sessions`/`ai_messages`；多会话、删除会话、最近 200 条历史、手动+自动压缩（摘要 + 归档）。
- **配置**：`ai_config` 单文档（模型/搜索/阈值/限额/明文 key），仅控制台可改，改完下一次请求生效，无需发版；客户端零配置。
- **流式**：`wx.cloud.callHTTPFunction({ enableChunked:true })` + SSE；客户端无 abort，停止生成走服务端 `POST /api/ai/chat/:requestId/stop`；函数超时 60s。
- **交互（2026-11-19 真机反馈修复）**：AI 聊天页顶部常驻返回键（导航栏固定，页面滚动不消失），返回会话列表；`navigateBack` 失败（如深链首屏）兜底 `reLaunch` 会话列表。输入框为多行 textarea：默认单行高度、随内容自动增高、最多约 6 行后内部滚动，回车换行，点「发送」提交；其余二级页导航栏同样固定顶部，返回键不随页面滚动消失。

- **交互补充（2026-11-19）**：AI 聊天输入按会话保存草稿，退出重进恢复；新建会话未输入未发送返回即删除（有草稿则保留，列表显示「草稿」；本机新建且 0 消息的遗留空会话也会清理）；参考来源卡片点击复制 URL（不做 `web-view` 外跳：业务域名需自有域名校验，AI 搜索结果域名不可控，复制最稳）。
- **评测（suite400，2026-11-19）**：400 条分层评测（dev 280/val 60/test 60，zh 260/en 140），新 fixture 46 只 approved + 6 负样本；优化后验证集 60/60、测试集 59/60（唯一失败为测试断言 bug，语义 60/60）；安全/隐私/语言/工具/引用门槛全部通过。详见 `docs/demo/ai-eval-suite400-20261119.md`。
- **旧预留**：`getAiSnapshot` 与 `aiAsk` 保留为 legacy（新客户端不调用），`config/app.aiEnabled` 为历史字段（前端开关已移除，服务端保留兼容）。
- 错误码：新增 `AI_RATE_LIMIT` / `AI_QUOTA` / `AI_UNAVAILABLE`（不改 `api/lib/respond.js` 的 CODES，共 10 个客户端可见错误码）；复用 `AI_NOT_CONFIGURED`。

### 3.9 照片墙与拍摄月份（F49–F51）

- **详情页折叠**：照片墙最多显示 **3 行**；普通用户 3 列（9 张）、管理员 2 列（管理员格子带「设为封面/删除」，6 张）。照片正好 3 行时不显示展开按钮；超过 3 行时显示「展开全部 N 张 ›」。
- **照片墙页**（`pages/gallery/index?catId=`）：顶部显示猫名 + 「共 N 张照片」；照片按月分组，月份从**现在到过去**倒序，标题格式「2026年11月」（EN `2026-11`）；每月下面是该月照片格子，点任意照片可全屏放大、左右切换。管理员在照片墙页也能长按/点「⋯」对任意照片「设为封面/删除」，避免折叠后第 7 张以后失去管理入口。
- **月份筛选**：页面顶部「全部 + 有照片的月份」chips，可多选；空选 = 全部；选中某几个就只显示对应月份分组。
- **占位图排除**：照片墙只展示 `cats.photos` 里的真实照片（有 `fileId` 且临时链接可解析）；本地占位图不进入照片墙。
- **独立上传页**：详情页「上传照片」不再直接弹系统选图，而是进入 `pages/photo-upload`：先选拍摄时间（只选到月，picker `fields=month`），再选照片（最多 9 张，可多次追加、可删除、可预览），点「上传」后逐张压缩上传；全部成功 → toast「上传成功」或「已上传 N 张，等待管理员审核」，随后自动返回详情页；部分失败保留失败照片可重试。
- **新建猫上传**：随档案上传的一张照片同样可选拍摄时间；不选默认**本月**。
- **服务端**：照片对象新增 `takenMonth: 'YYYY-MM'`；上传/提交时校验格式且不能晚于当前月，否则 `VALIDATION err.photo.monthInvalid`；缺省写当前月（UTC+8）。
- **审核可见**：管理员在审核中心列表、审核详情（含新增单张照片审核）都能看到用户提交的拍摄月份。
- **存量迁移**：新增 owner-only、幂等 action `backfillPhotoMonths`，把已有照片缺失的 `takenMonth` 统一补为当前月；本次已执行（16 只猫 / 45 张照片 → 2026-11）。

### 3.10 我的提交与审核中心（F52–F54）

- **我的提交**：从「我的」进入后，列表混排两类提交，每条开头标类型（添加新猫 / 添加照片）与审核状态（待审核 / 已通过 / 已驳回；照片提交为待审核/已审核两态）。
  - **搜索**：关键词匹配猫名/提交人；**筛选**：提交类型 + 审核状态；逻辑与首页一致（维度内单选、维度间 AND）。
  - **查看**：点击未通过的提交进入「提交详情」，可完整查看自己提交的字段、性格标签、关系、照片（含拍摄月份）与驳回理由；已通过的新猫直接进猫详情。
  - **编辑并重新提交**：
    - 待审/被驳回的**新猫**：进入提交表单的全量编辑模式（名字、校区、出生年月、性别、品种、简介、标签、状态位、关系、照片均可改），保存后**更新同一条待审记录**（`status=pending`、清空驳回理由），不会在管理员审核中心新增一条。
    - **照片规则（owner 2026-11-17 二次修复）**：一条待审提交只有**一个照片槽位**（最多 1 张）。有原照片时点照片更换（保持同 `photoId`、同一条审核）或右上角 × 删除；**原照片删光后重新出现「选择照片」入口**，可再选一张；保留原照片又传新图按追加拒绝（`err.photo.replaceOnly`）。前端由 `utils/photo-edit.js` 的 `photoEditState` 控制原图/新图预览/添加入口/月份行显隐，服务端以槽位上限 1 兜底。
    - **删除提交（F56，owner 2026-11-17）**：待审/被驳回的提交可由提交者自己删除，删除后管理员审核中心与红点不再出现。**待审/被驳回新猫**整条删除（连带提交时预存的关系、收藏与照片文件清理）；**待审照片**只删该张；已通过的提交不可删除。列表行有「删除」快捷入口、提交详情页有「删除提交」按钮，均二次确认。
    - **待审照片**：进入「更换照片」页，上传后**原地替换同 photoId** 的文件与拍摄月份，审核条目不变。
  - 服务端新增 `getMySubmission`（仅本人/本人上传的照片）、`updateMySubmission`（仅本人 pending/rejected 新猫）、`replaceMyPendingPhoto`（仅本人 pending 照片）、`deleteMySubmission`（本人待审/被驳回新猫、本人待审照片）；均有归属与状态校验，`getMySubmission` / `listMySubmissions` 下发 `canDelete`。（v2.12 起不再有待审编辑。）
- **审核中心**：不再分组，改为**一条条审核信息**平铺，只有「新提交 / 待审照片」两类。
  - 每条开头类型徽标（添加新猫/添加照片），旁边猫名/缩略图/校区/提交人/拍摄月份。
  - 顶部搜索（猫名/提交人关键词）；筛选支持**审核类型**与**提交用户**；搜索与筛选叠加，逻辑与我的提交一致。
  - 新猫行可直接「通过/驳回」，照片行点进审核详情处理（原审核详情页不变，v2.12 起不再有编辑审核详情）。
- **集合初始化**：移除「用户管理 → 配置 → 初始化新集合」按钮；`ensureCollections` action 保留为部署/运维接口，部署前由开发执行（本次已执行：`cat_favorites` / `cat_relations` 均已存在）。
- **性能优化（v2.5，owner 2026-11-17）**：普通用户重新提交时「加载中」过久——根因是照片上传体积大（旧压缩策略最多仍上传 ~1.08MB）且上传/接口无超时兜底。现改为：
  - **逐级压缩**：提交单张照片长边 ≤1280、目标 ~250KB、硬上限 700KB；批量上传长边 ≤1600、目标 ~350KB、硬上限 800KB；质量 80/60/45/35 + 长边逐级下调，命中目标即停（1.45MB 最坏测试图从 1.08MB 降到 115KB / 263KB）。
  - **选图后台上传**：选完照片立即压缩+上传，预览下显示「正在压缩/正在上传/照片已上传，提交更快」；点提交时通常已传好，只等剩余部分。
  - **阶段提示**：提交时按「正在压缩照片… / 正在上传照片… / 正在提交…」更新 loading，用户知道卡在哪一步。
  - **超时兜底**：压缩 4s / 文件信息 1.5s / 上传 45s / 云函数 20s，超时给出可重试提示，不再无限「加载中」。
  - **批量并发**：照片墙一次上传多张改为 3 路并发（压缩→上传→登记），9 张不再逐张串行。
  - **启动预热**：已登录时启动静默调用 `ping`，降低首次操作的冷启动等待；`submitCat` 的同名校验与关系校验改为并行。
- **审核可见性与批量审核（v2.6，owner 2026-11-18）**：
  - **待审照片可见性**：普通用户上传照片后进入待审，**只有上传者本人**能在猫咪详情/照片墙看到这几张带「待审」角标的照片；其他普通用户、管理员、创建者都看不到（公开页面只展示已通过照片）。管理员只在**审核中心**查看和审核待审照片（审核详情走 `getCat({ audit: true })` 专用读取入口，仅管理员生效）。
  - **一次提交批量审核**：批量上传的几张照片共用 `batchId`，审核中心把它们合成**一条**「添加照片 · 共 N 张照片」；点进去可多选（单选/多选/全选/取消全选）、点「放大」逐张看大图，选中的照片点「通过/驳回」一次性处理，**未选中的照片继续等待审核**，全部审完这条审核自然从列表消失。历史没有 batchId 的待审照片按「猫 + 上传者」合并，同样可以一次审多张。
  - **筛选 chips 修复**：审核中心/我的提交的类型/状态/用户 chips 之前用 `setData` 之前的旧值重建 tabs，导致「高亮慢一拍、点了切不过去、选了 A 却按 B 过滤」。现改为显式传入目标 key（`utils/chips.js` 纯函数），高亮与列表即时同步；chip 热区加大到 64rpx 并加按压反馈，审核中心的用户筛选去掉横向 `scroll-view` 避免点击被滚动手势吃掉。
  - **审核详情上传者昵称**：照片上传时未设置自定义昵称（`uploaderNickname=null`）时，旧逻辑会把同一只猫其他照片的上传者昵称当成这张照片的上传者（出现「别人上传、显示乐乐饲养员」）。现在按 `uploaderId` 从 `users` 表解析真实昵称（审核列表/详情一致），解析不到才退回照片自带昵称。
- **我的提交照片分组与删除（v2.7，owner 2026-11-18）**：
  - **提交列表与审核中心一致**：普通用户一次批量上传的多张照片在「我的提交」里合成**一条**「添加照片 · 共 N 张照片」（同 `batchId`；历史数据单张成组），点进去看这次上传的几张照片与各自审核状态。
  - **每张状态漂浮显示**：已通过 → 「已通过」角标；已驳回 → 「已驳回」角标；还没审核 → 无角标。
  - **可删规则**：未审核/已驳回的照片可以单选、多选、全选后删除；已通过的照片不能删（点了直接看大图）。**只要这组有一张已通过，就不能整组删除**，只能逐张删未通过的；**完全没有已通过时**（全待审或待审+已驳回）可以直接「删除整条提交」。
  - **删除同步**：删掉待审照片后审核中心对应条目立即消失；删掉的已驳回照片连同云存储文件一起清理；整组删光后我的提交里这条提交消失。
  - **服务端语义调整**：审核「驳回」照片改为把状态置 `rejected`（不再直接删除照片/文件），这样上传者能看到「已驳回」并自行删除；已驳回照片不再进入任何公开页面与审核队列。
- **我的提交照片状态两态（v2.8，owner 2026-11-18）**：
  - 照片提交在「我的提交」列表**只有两种状态**：`待审核`（这条提交里还没被删的照片仍有未审核的）与 `已审核`（剩下的照片全部审核完，通过/驳回都算审核完）。不再显示「已驳回」。
  - 批量上传的照片提交**审核完成后仍保留在列表**（显示「已审核」），不会因为全部通过而消失；历史单张上传（无 `batchId`）没有「一次提交」概念，只在还有待审/已驳回照片时展示，避免历史已通过照片堆满列表。
  - 状态筛选新增「已审核」chip；「已通过 / 已驳回」仍只用于新猫提交。
  - 状态角标颜色：待审核（琥珀）/ 已审核（绿）。
- **照片并发写入数据修复（v2.9，owner 2026-11-18）**：
  - **问题**：一次提交上传 9 张照片，猫咪详情只显示 8 张（不同角色账号都可能出现）。根因是 v2.5 把客户端上传改成 3 路并发后，云函数 `uploadPhoto` 仍是「读整条 `cats.photos` → 追加一张 → 整个数组写回」；两个请求同时读到同一份数组时，后写回的把先写回的照片覆盖掉，照片静默丢失。
  - **上传改原子追加**：`uploadPhoto` 追加照片改用云数据库原子操作 `db.command.push`（并原子自增 `photosVersion` 版本号），不再读-改-写整个数组；并发上传多少张就落库多少张，角色无关（普通用户/管理员/创建者同一条链路）。
  - **其它写照片路径乐观锁**：审核（`reviewPhotos`/`approvePhoto`/`rejectPhoto`）、删除照片、删除我的照片提交、替换待审照片、编辑我的提交、审核通过/驳回提交都会整段改 `photos`，统一改为按 `photosVersion` 带版本条件写回，冲突自动重读重算重试（最多 6 次），重试仍冲突返回 `err.common.busy`。这样「审核写回时把刚上传的照片抹掉」「删除与上传交错后照片复活/丢失」也一并修复。
  - **客户端重试不拆单**：上传页部分失败后点重试沿用同一个 `batchId`，重传的几张仍归入同一次提交（否则审核中心一次提交会裂成两条）。
  - **兼容**：老数据没有 `photosVersion` 时按「字段不存在」做首次版本条件；`photosVersion` 服务端用于乐观锁（公共 `projectCat` 投影不下发）；v2.13.3 起 `getMySubmission` 会下发该字段，客户端重新提交时回传做 CAS。
- **照片墙批量删除（v2.10，owner 2026-11-18）**：
  - **详情页「查看全部」常显**：猫咪详情页照片区仍然最多显示 3 行，但**不管有没有超过 3 行**，照片下方都有「查看全部 N 张」（超过 3 行时文案为「展开全部 N 张」）按钮，点击进入原来的按月分组照片墙页；只有 1 张照片也会显示，点进去就是同一个照片墙。
  - **管理员/创建者在照片墙批量删除**：照片墙右上角有「选择」按钮（仅 admin/owner 可见，普通用户没有），点一下进入选择模式；照片可逐张点选/取消，也可以「全选/取消全选」（作用于当前月份筛选后的照片）；底部出现「删除所选」按钮，**没选照片时按钮置灰不可点**，选了之后变红可点；点击后弹出确认框（提示将删除 N 张、不可恢复），确认后调用 `deletePhotos` 一次删除多张。
  - **删除语义**：删除失败/部分已不存在的照片幂等跳过；删除后封面自动回退到剩余第一张已通过照片（没有则置空）、云存储文件同步清理、`photosVersion` 递增（与并发上传/审核交错不丢数据）；普通用户即使直接调接口也会被服务端 FORBIDDEN 拒绝。
  - **入口保持**：详情页原有的单张「设为封面/删除」管理入口保留；选择模式只出现在照片墙，避免在详情页误触。
- **未登录入口收紧（v2.11，owner 2026-11-18）**：
  - **「我的」页未登录**：底部 tabBar 收起（不登录不能靠底部 tab 切走），顶部导航标题从「我的」改为「登录」；页面内容仍是「请先登录」+ 登录按钮。
  - **登录页未登录**：左上角返回箭头隐藏（登录是唯一出口），底部 tabBar 也隐藏（防御性调用 `wx.hideTabBar`，正常非 tab 页本就不显示）；登录成功后 reLaunch 首页并恢复 tabBar。
  - **退出登录**：直接 reLaunch 登录页，登录页同样没有返回箭头与 tabBar，避免退出后还能绕过登录页点 tab/返回。
  - **登录后恢复**：首页/数据 tab 页 `onShow` 主动 `wx.showTabBar` 恢复底部导航；「我的」页登录态标题恢复「我的」。
  - 纯逻辑抽到 `utils/access.js`（标题 key / 是否隐藏 tab / 是否显示返回箭头）与 `utils/tabbar.js` 的 `syncTabBarVisibility`，并补单测。
- **移除「待审编辑」审核流程（v2.12，owner 2026-11-18）**：
  - **背景**：审核中心原本有三类条目：添加新猫、添加照片、待审编辑（普通用户修改已通过猫档案 → `pendingEdit`）。但「待审编辑」的前端入口早已不再提供，线上也没有任何 `pendingEdit` 数据，成为「后端保留、前端不可达」的死流程。owner 确认只保留前两类审核。
  - **服务端**：`updateCat` 改为**仅管理员**可直接修改已通过档案（非管理员一律 `FORBIDDEN`）；删除 `pendingEdit` 的写入/投影/合并/驳回/撤回逻辑；`listPending` 不再返回 `pendingEdits`，`countPending` 的 `counts` 只剩 `{newCats, photos, total}`；`getMySubmission` / `listMySubmissions` 不再产生 `edit` 类型；`deleteMySubmission` 不再支持撤回待审编辑（已通过档案不可删除）；历史数据里若残留 `pendingEdit` 字段，一律忽略（不投影、不计数、不进审核）。
  - **前端**：审核中心与「我的提交」的「提交类型」筛选只剩全部类型 / 添加新猫 / 添加照片；审核详情页移除 edit 的「待审修改」前后对比模式；「我的提交」详情页移除编辑/撤回编辑入口；`submit` 页管理员编辑档案能力保留，普通用户不再有待审编辑回填逻辑。
  - 文档保留 v2.3 的历史记录，本次在 PRD 变更记录与验收文档里注明这是对待审编辑能力的回滚。

### 3.11 性格标签扩展（F69，v2.13）

- **背景**：v2.0 只有 5 个标签（温顺/胆小/亲人/害羞/贪吃），覆盖不了校园猫最常见的「怕人」「高冷」「粘人」等状态，也没有活跃度维度；校园里「看到人就跑」的猫很多，需要一条明确的接近提示。
- **标签集合（12 个，顺序即表单显示顺序，每行 4 个）**：

| key | 中文 | 英文 | 判定标准（路人可观察） |
|---|---|---|---|
| `friendly` | 亲人 | Friendly | 愿意靠近人、可以摸 |
| `clingy` | 粘人 | Clingy | 主动贴人 / 跟脚 / 蹭手 |
| `aloof` | 高冷 | Aloof | 不主动理人，但也不躲 |
| `shy` | 害羞 | Shy | 想靠近又不敢，见生人退半步，熟了会亲人 |
| `fearful` | 怕人 | Fearful | 看到人就跑 / 躲起来，不让人靠近 |
| `gentle` | 温顺 | Gentle | 不哈气、不伸爪，配合度高 |
| `nervous` | 胆小 | Nervous | 容易被声音、突然动作吓到、炸毛，不一定躲人 |
| `grumpy` | 会凶 | Grumpy | 会哈气 / 拍爪，建议别伸手 |
| `playful` | 活泼 | Playful | 爱跑爱扑，逗猫棒一响就来 |
| `lazy` | 慵懒 | Laid-back | 大部分时间趴着睡 |
| `curious` | 好奇 | Curious | 爱凑近闻新东西 / 新面孔 |
| `foodie` | 贪吃 | Foodie | 见吃的就凑，容易被收买 |

- **三个「怕」的区分**：怕人＝跑（不让人靠近）、胆小＝吓（易受惊，不一定躲人）、害羞＝想看又不敢看（观望型）；文案与 PRD 都要写清，避免三个都勾。
- **上限**：每只猫最多 **4 个**。前端选满 4 个后再点只 toast「性格标签最多选 4 个」，不写入；服务端 `validateCatFields` 超限返回 `VALIDATION err.cat.tagsTooMany`，**不静默截断**。
- **兼容**：原 5 个 key 与中文名保持不变，历史数据零迁移；历史猫若带 >4 个标签（旧上限为 5），编辑时原样回显，保存时需先取消到 4 个；未注册 key 仍原样显示、不崩。
- **一致性门禁**：客户端 `utils/tags.js` 的 `TAG_DEFS` / `MAX_TAGS`、服务端 `seed-data.TAG_KEYS` / `cat-edit.MAX_TAGS`、两份 i18n 的 `tag.<key>` 必须一致；新增 `scripts/check-tags.js` 并接入 CI（key 集合与顺序、上限、双语、孤儿 key）。
- **不做**：按标签筛选/搜索、标签热度统计、标签说明弹窗；「话痨」本次不进集合（低频且常与其他标签共现，后续按同一扩展流程可加回）。

### 3.12 代码审计修复（F70，v2.13）

对 v2.13 工作区做了一轮前后端只读审计，修复以下已确认问题（均补单测或模拟器验证）：

- **审核并发**：提交者删除改为带 `status in (pending, rejected)` 条件的物理删除，避免与「管理员通过」并发时把刚通过的档案删掉；照片删除对已不存在的 id 跳过（重试幂等）。
- **关系 / 查重**：`updateMySubmission` 先校验关系再写猫，关系目标失效时不再出现「接口报错但名字/状态已改」的半写；编辑提交、管理员改名都补同校区同名查重，`approve` 通过前也复查同名，避免两条同名待审先后通过。
- **照片**：单张删除统一用 `nextCover` 回退封面并清理云存储文件（此前只有批量删除会清）；编辑提交关系失败时不再漏删被换掉的照片文件。
- **状态位**：`isNeutered / isAdopted / isInCatStar` 统一归一成布尔，字符串/数字不能伪装成 true，避免前端显示与看板统计口径相反。
- **我的提交**：items 下发 `submitterId / submitterName`，按提交人搜索可用；驳回原因不再用旧值兜底（重新提交后不显示已清空的驳回原因）。
- **客户端**：审核详情切语言不再重置已勾选照片，校区/月份文案跟随语言刷新；批量上传页顶部「给 X 上传照片」改为 i18n；照片过大的错误补 `msgKey`（不再显示「输入有误」）；压缩产物体积量不到时不再按原图体积误判过大；首页/收藏搜索不区分大小写；审核中心「未知提交人」筛选生效；`tabbar.updateTabBar` 在 Node 环境不抛错；`submit` 页编辑提交标题切语言后保持正确。
- **点赞**：`unlike` 改为条件自减（以读到的 `count` 作为更新条件，CAS 成功才扣 `likeTotal`），并发取消赞不再让总数虚高；`count <= 0` 时不动总数，连续冲突返回当前值不扣（v2.13.1）。
- **登录**：token 失效时首页静默登录自愈不再被全局 `UNAUTHORIZED` 跳转打断（`callApi` 支持 `suppressAuthRedirect`）；`handleUnauthorized` 同时清 `globalData.user`，避免沿用旧身份。
- **门禁 / 文案**：补 `photo.processing`；`check-tags` 冻结原 5 个 key（改名/删除即失败）；删除 v2.12 遗留的 `err.cat.notApproved` 孤儿 key。

### 3.13 「我的提交」照片移除与编辑页加固（F72，v2.13.2）

- **问题**：普通用户编辑待审/被驳回的新猫提交时，点原照片换新图后再点「移除」，被替换的原照片又会显示出来；需求是移除后槽位清空、回到「+ 选择照片」的初始上传入口。根因是「移除」只清掉了 `photoPreview`，没有把 `replacePhotoId` 指向的原照片一起删掉。
- **删除语义**：`utils/photo-edit.js` 新增纯函数 `photoRemovePatch`，两个入口共用：
  - 点预览区「移除」：丢弃新图；如果新图是在替换原照片，原照片一并从槽位删除（本次修复核心）；
  - 点原照片右上角 ×：只删这张原照片；若它正是换图目标，新图预览一起作废。
  - 返回 `droppedExisting / droppedPreview / slotEmpty`；槽位清空时页面把拍摄月份重置回本月，避免下一张新图继承已删照片的月份。
- **编辑页门禁**（同轮自审修复）：
  - 加载完成前隐藏表单，照片入口与提交按钮禁止操作；加载失败只显示错误 + 重试。之前用户可在 `getMySubmission` 返回前先选图，加载结果会把 `replacePhotoId` 清空，提交必报 `err.photo.replaceOnly`，补救时「移除」还可能删掉原照片。
  - 加载失败不再允许用空表单提交（否则 `keepPhotoIds=[]` / 空 `relations` 会清掉原照片和关系）。
  - 下拉刷新对「我的提交」改走 `getMySubmission`（此前误调 `getCat`，普通用户必然 `err.cat.notFound`）。
  - 服务端 `canEdit=false`（编辑期间管理员已通过）时禁用提交并提示 `err.cat.notPendingEdit`。
- **周边修复**：`onUnload` 在「未提交且不在提交中」时清理已上传未引用文件（避免云存储孤儿，提交中/已提交仍不删）；上传阶段同步刷新「正在上传照片…」文案；`onRemovePhoto` 补 busy 守卫；切语言后原照片月份标签跟随刷新；换图提示补充「点移除会连原照片一起删除」。
- **测试**：新增 `cloudfunctions/api/tests/client-submit-photo-remove.test.js` 13 条（页面 handler 接线：换图移除、× 删除、下拉刷新、加载门禁、提交拦截、`onUnload` 清理、上传文案、切语言、重试）；`client-photo-edit.test.js` 新增 5 条纯函数用例。
- **兼容/部署**：纯客户端改动，云函数无需重新部署；已上传的体验版 1.0.6 不含此修复，需 owner 同意后重新上传并「选为体验版」。

### 3.14 服务端审计修复（F73，v2.13.3）

对 v2.13.2 前的服务端只读审计发现做集中修复，全部补回归测试：

- **云文件删除安全（F1）**：`lib/cloud-files.js` 改为一律先扫描 `cats.photos[].fileId` 判断文件是否仍被引用，仍被引用则跳过删除，扫描失败 fail-closed。修复「任意登录用户把公开接口拿到的他人 `fileId` 登记进自己待审提交，再撤回/替换触发云存储删除」的高危路径；软删猫的引用不阻止清理。
- **照片并发版本（F2/F10）**：`getMySubmission` 下发 `photosVersion`，客户端重新提交时回传；`updateMySubmission` 在乐观锁回调里比对版本、并校验 `keepPhotoIds` 均为当前真实照片，陈旧/多端请求返回 `CONFLICT err.photo.stale`，不再静默删掉另一端刚换的照片。`keepPhotoIds`/`replacePhotoId`/`photosVersion` 类型非法返回 `VALIDATION err.photo.invalidParams`。旧客户端不传版本保持兼容。
- **历史多照片收敛（F3）**：待审/被驳回提交若残留 >1 张照片，重新提交时按「本次替换目标 → 原封面 → 第一张」收敛到 1 张，多余文件清理。
- **封面语义（F12）**：待审提交的 `coverPhotoId` 不再指向待审照片（与 `submitCat` 一致，审核通过时补封面）。
- **replaceMyPendingPhoto（F4/F6/F7）**：替换成功后清理旧云文件；返回 `projectPhoto` 白名单字段（不再透 `uploaderId` 等 DB 原始对象）；照片已被审核返回 `CONFLICT err.photo.alreadyReviewed`（不再误报 FORBIDDEN）。
- **撤回提交（F5/F13）**：`deleteMySubmission` 改为两阶段（乐观锁置 `deleted:true` 并基于最新文档取照片文件 → 物理删除 + 清理），与并发编辑交错时不会漏删新文件；重复删除/已删除返回幂等成功（不再 NOT_FOUND）。
- **列表分页（F9）**：`listPending`/`countPending`/`listMySubmissions` 改 `fetchAll` 分页取全量，不再只扫前 100 只猫；照片提交挂在第 100 只之后也不会从审核中心/我的提交消失。
- **失败上传清理（F11）**：客户端在服务端明确 `VALIDATION` 拒绝后删除刚落库的候选云文件（本地预览保留，重试会重传），减少云存储孤儿。

**兼容**：照片参数为新增可选字段；旧体验版 1.0.6 不传 `photosVersion`、不认新错误码时仍可正常提交（错误文案回退通用 CONFLICT/VALIDATION）。

### 3.15 全项目复查修复（F74，v2.13.4）

在 v2.13.3 服务端审计修复后，派 3 个只读 agent 分别复查云函数后端、小程序页面、客户端工具层/契约，修复以下已确认问题（均补回归测试）：

**云函数**

- **并发审核同名（中）**：`approve` 写成功后复查同校区同名已通过档案并回滚本次通过，消除两个管理员并发通过两条同名 pending 的 TOCTOU；最多 1 条同名通过。
- **管理员并发编辑（低）**：`updateCat` 只写本次 patch 字段（原实现整段写回，两个管理员并发改不同字段会丢一个）；并限制只可编辑已通过档案（PRD v2.12 契约）。
- **注销级联（低）**：`deleteAccount` 清理 pending + rejected 提交及关系，catId 分页取全量（原只清 pending 且最多 100 条）。
- **照片删除幂等（低）**：`deleteMySubmission` 照片分支对「已不存在/已删除」返回幂等成功 `count:0`。
- **错误码语义（中）**：`router` 对普通异常返回新增 `INTERNAL err.INTERNAL`，不再伪装 `VALIDATION`；`updateMySubmission` 关系写失败时抛 INTERNAL 且先清理已被替换的旧文件，避免客户端误删已落库的新文件。
- **照片数量（低）**：单猫照片上限 100（`err.photo.tooMany`）；批量删除/审核一次超过 50/100 张明确 `err.photo.tooManySelection`，不再静默截断。
- **投影/归一（低）**：`uploadPhoto`/`replaceMyPendingPhoto` 返回 `projectPhoto` 白名单；`projectCat` 读侧统一归一 `isNeutered/isAdopted/isInCatStar/isMissing` 布尔。
- **列表昵称（低）**：`fetchUsersByIds` 分页取全量，审核中心 >100 个提交人不再丢昵称。

**小程序**

- **我的提交刷新竞态（中）**：`loadMySubmissionForEdit` 成功时重置换图预览/候选上传，修复下拉刷新后「原图 + 新图预览 + 无 replacePhotoId」导致提交必报 `err.photo.replaceOnly`；加载加请求序号，旧请求失败不再覆盖新成功结果。
- **结果不确定不删文件（中）**：提交请求发出后网络超时/未知失败置 `photoUncertain`，退出页面/换图不再自动删除可能已落库的候选云文件（仅 `VALIDATION` 明确失败才清理）。
- **照片版本冲突（中）**：`err.photo.stale` 时自动刷新 `photosVersion` 与照片快照（不丢表单字段、不删候选文件），用户可直接重试。
- **管理员编辑门禁（中）**：编辑档案页复用加载门禁，加载中/失败隐藏表单并可重试，失败时禁止提交，避免空表单清空简介/标签/状态位与全部关系。
- **关系弹层竞态（低）**：`loadRelationOptions` 加请求序号，快速切校区时旧响应不覆盖新列表。
- **错误态/重试（低）**：审核详情、审核中心、我的提交、用户管理、详情页补 loading/error + 重试，不再把加载失败混成空态；详情失败时清掉旧档案内容。
- **文案/交互（低）**：删猫成功 toast 改为「已删除档案」；审核/照片墙/我的提交预览按 URL 值定位当前图，不再因个别临时链接失败而点 A 看 B；历史多照片替换时按被替换照片自己的拍摄月份预填。

**门禁**

- `check-i18n` 增加 `msgKey` / `showStage` / `labelKey|titleKey|emptyTextKey|errorKey|navTitleKey` / WXML `title-key` 字面量扫描；新增运行时动态 key 冒烟测试（关系/性别/状态/筛选/品种/标签/错误码）。
- 新增 `ACTIONS` 契约测试（action 唯一、关键 auth 级别、handler 导出存在、客户端 `callApi` 字面量 ⊆ ACTIONS）；新增 client cats/errors/breeds utils 边界测试。

### 3.16 点赞数据治理与第二轮复查（F75，v2.13.5/v2.13.6）

**点赞数据治理（v2.13.5）**

- 根因：种子猫预置了虚假 `likeTotal`（12/7/21 等）且没有对应 `cat_likes` 明细；历史测试点赞也可能指向已删除用户/猫，导致「所有真实用户取消赞后仍有赞」。
- 修复：`lib/seed-data.js` 种子猫 `likeTotal` 一律为 0；新增 owner-only `reconcileLikes`：删除不存在用户/不存在或已软删或非 approved 猫的点赞行、清理 count<=0 行、迁移非复合 `_id` 行，并按剩余 `cat_likes.count` 之和用原子 `inc` 增量重算 `likeTotal`（对账窗口内新 like/unlike 不被绝对值覆盖；删除前二次确认用户/猫仍缺失；读失败 fail-closed）。
- 配套：`deleteCat` 软删时清理点赞/收藏/评论并把 `likeTotal/favoriteTotal` 归零；`deleteAccount` 点赞/收藏分页全量、按实际删除结果原子回补，并撤回本人在他人猫上的 pending/rejected 照片（清文件、回退封面）；`like/unlike`、`favorite/unfavorite` 第二笔写失败时回滚明细；新增 `reconcileFavorites`、`cleanupDeletedCatComments`。
- 线上结果：对账前 likeTotal 合计 127（含种子伪造），对账后 25（owner 真实点赞），第二次对账 `catsAdjusted:0` 幂等；端到端临时猫 like×2 → unlike×2 回到 0。

**第二轮复查（v2.13.6）**

- 云函数：`updateCat` 并发改名写后复查/回滚（approved 同校区同名 ≤1）；`submitCat` 关系半失败回滚时清已写关系行；`reconcileLikes/reconcileFavorites` 二次确认读失败时保留并计入真实行；`deleteAccount` 复核读失败时按已删快照回补或明确失败；`fetchAll` 固定 `orderBy('_id')` 防并发分页重复/漏行；`listComments` 校验猫存在且未删；批量评论软删改循环 `updateWhere`。
- 小程序：首页静默登录只在 `UNAUTHORIZED` 时清 token 走微信登录（网络错误保留原身份）；首页补 loading/error + 重试与空态重算；首页/收藏页/详情页点赞/收藏与在途刷新竞态（作废或重拉，旧快照不覆盖刚应用的计数）；收藏按钮请求中忽略连点；详情评论系统昵称切语言刷新、审核详情上传者昵称 `displayNickname` + i18n 分隔文案；详情/审核预览定位失败不回退第一张；`my-photos` 错误态补重试；编辑提交页下拉刷新有未保存修改时先确认。
- 门禁：新增 `client-index-login`、对账/级联/并发同名/未知读等回归；单测 574/574，i18n 554/554。

## 4. 数据模型

### 4.1 cats 新增

```js
breed: null | 'lihua' | ... | 'mixed',
// photos[] 子文档新增（PRD §3.9）
// photo.takenMonth: 'YYYY-MM'，拍摄月份；老数据缺失时读取侧按当前月兜底
// photosVersion: number（v2.9）照片数组并发版本号；服务端乐观锁用，v2.13.3 起 getMySubmission 下发供客户端回传 CAS（公共投影不下发）
isMissing: false,
favoriteTotal: 0,
adoptedAt: null | timestamp,
neuteredAt: null | timestamp,
missingAt: null | timestamp,
catStarAt: null | timestamp,
```

### 4.2 cat_favorites

```js
{ _id: `${userId}_${catId}`, userId, catId, createdAt }
```

### 4.3 cat_relations

```js
{ _id: `${aId}_${bId}`, aId, bId, type, inverseType, createdAt, updatedAt, createdBy }
// aId < bId；type 表示 bId 相对 aId（aId 页面展示），inverseType 表示 aId 相对 bId（bId 页面展示）
// 旧文档没有 inverseType 时读取侧按 inverse(type, sex(aId)) 兜底
```

### 4.4 种子数据

补 `breed`、`isMissing`、四个时间字段、3–4 条关系（`seeded:true`）；保持 10 只猫/2 校区。预期概览：总数 10、现存 7、领养 1、失踪 1、喵星 2；绝育全部 6、现存 4/7；性别 5/4/1；本月新增 10、领养 1、绝育若干、失踪 1、喵星 0。

## 5. 服务端设计

### 5.1 action 变化

新增 7 个：

| action | auth | 入参 | 返回 |
|---|---|---|---|
| `favorite` | true | `{catId}` | `{favorited:true, favoriteTotal}` |
| `unfavorite` | true | `{catId}` | `{favorited:false, favoriteTotal}` |
| `listFavorites` | true | `{campus?, sort?}` | `{cats:[...], total}`（`sort` 同 `listCats`：`likes` 默认 / `newest`） |
| `listCatOptions` | optional | `{campus?}` | `{cats:[{_id,name,campus,sex,breed,coverFileId}]}` |
| `getStats` | false | `{campus:'all'|'xitucheng'|'shahe'}` | 见 5.4 |
| `getAiSnapshot` | false | `{}` | 见 5.5 |
| `ensureCollections` | true(owner) | `{}` | `{created:[],existed:[]}` |
| `backfillPhotoMonths` | true(owner) | `{}` | `{month:'YYYY-MM', updatedCats, updatedPhotos}`（幂等迁移） |
| `getMySubmission` | true | `{catId, photoId?}` | 本人新猫/照片的完整提交详情（含 `canEdit`） |
| `updateMySubmission` | true | `{catId, fields, relations?, keepPhotoIds?, replacePhotoId?, photoFileId?, photoSize?, photoTakenMonth?, photosVersion?}` | 更新同一条待审新猫并重新进入 pending；`photosVersion` 不匹配返回 `CONFLICT err.photo.stale` |
| `replaceMyPendingPhoto` | true | `{catId, photoId, fileId, size?, takenMonth?}` | 同 photoId 原地替换待审照片 |
| `deleteMySubmission` | true | `{catId, photoIds?}` | 删除（撤回）本人待审/被驳回提交；整条删 / 删待审或已驳回照片（可批量），已删除/不存在时幂等成功，返回 `{deleted, type, count?}` |

改动：`listCats` / `getCat` 补 `breed/isMissing/favoriteTotal/myFavorited`，`getCat` 补 `relations`；`submitCat` / `updateCat` 支持品种、失踪、关系与时间戳；`approve` / `reject` / `deleteCat` / `seed` / `reset` 处理新集合清理。v2.2：`uploadPhoto` 增加 `takenMonth`，`submitCat` 增加 `photoTakenMonth`，`projectPhoto` 暴露 `takenMonth`，新增 `backfillPhotoMonths`。v2.3：`listPending` 增加扁平 `items`（类型/提交者/缩略图/拍摄月）；`listMySubmissions` 增加 `items`（新猫/编辑/照片）；新增 `getMySubmission` / `updateMySubmission` / `replaceMyPendingPhoto`；`flattenPendingPhotos` 带 `uploaderId`。v2.4：`updateMySubmission` 照片改为「单槽位」规则（删光后可重新添加一张，保留原图又追加仍拒绝）；新增 `deleteMySubmission`；`listMySubmissions` / `getMySubmission` 下发 `canDelete`。v2.7：`photoVisible` 进一步隐藏 rejected（仅「我的提交 → 照片提交」可见）；照片审核「驳回」改为置 `status=rejected` 保留照片；`listMySubmissions` 照片提交改为按 `batchId` 分组（含每张状态计数 / `deletableIds` / `canDelete`）；新增 `getMyPhotoSubmission`；`deleteMySubmission` 支持 `photoIds` 批量删待审/已驳回照片（已通过拒绝、文件清理、封面回退）；`getMySubmission` 照片 `canDelete` 含 rejected。v2.8：`listMySubmissions` 照片提交状态改为 `pending`（还有未审核）/ `reviewed`（全部审完）两态，批量上传的组审核完成后仍返回；历史单张组仍只在待审/已驳回时返回。v2.6：`photoVisible` 改为 pending 仅上传者本人可见（管理员公开页面也不可见），`projectCat` 新增 `audit` 读取模式；`getCat` 支持 `audit: true`（仅管理员）并解析 `photo.uploaderName`；`uploadPhoto` 接收并保存 `batchId`；`listPending` 照片条目按 `batchId`（历史数据按猫+上传者）分组（`groupId/photoIds/photoCount`），`counts.photos` 按条目计数；新增 `getPhotoReview` 与 `reviewPhotos`（批量通过/驳回、未选中保留；v2.7 起驳回改为保留 rejected 状态）；旧 `approvePhoto`/`rejectPhoto` 复用同一实现保持兼容。

### 5.2 投影与可写字段

- `PUBLIC_CAT_FIELDS` 增加 `breed`、`isMissing`、`favoriteTotal`；`PUBLIC_PHOTO_FIELDS` 增加 `takenMonth`（普通用户/管理员/审核页都需要看）。
- `BASE_WRITABLE` 增加 `breed`；`SUBMIT_USER_WRITABLE` 增加 `breed`、`isMissing`；`ADMIN_WRITABLE` 增加 `isMissing`。
- 关系不通过 `pickWritable`，在 `submitCat`/`updateCat` 里单独校验与保存；已通过档案的关系仅管理员可改。
- 非管理员仍拿不到 `location`、`rejectReason`、`photos[].uploaderId`；历史 `pendingEdit` 字段不再投影。

### 5.3 关系算法（`lib/relations.js`）

- `pair(a,b)`：排序后的 `{aId,bId}`。
- `inverse(type, sexOfDescribed)`：
  - friend→friend
  - mother/father→`childOf(sexOfDescribed)`（male→son，female→daughter，null→child）
  - son/daughter/child→`parentOf(sexOfDescribed)`（male→father，female→mother，null→mother）
- 写入：同时存两份角色 —— `type`（bId 相对 aId）与 `inverseType`（aId 相对 bId）。
  - 当前猫是 aId：`type = 用户选择`，`inverseType = inverse(type, 当前猫性别)`。
  - 当前猫是 bId：`inverseType = 用户选择`，`type = inverse(inverseType, 当前猫性别)`。
- 读取：当前猫是 aId → `type`；当前猫是 bId → `inverseType`（旧文档无 inverseType 时才逆推）。
- 对方保存表单时，如果当前视角显示类型未变，保留原 `type/inverseType`，避免有损往返改写；当前猫性别变化时只重规范化“当前猫自己的角色”，另一侧角色不变。
- `validateTypeForSex(type, targetSex)`：friend 任意；mother 只允许 female/null；father/son 只允许 male/null；daughter 只允许 female/null；child 只允许 null。
- `saveRelations(db, cat, list)`：去重、最多 20 条、禁止自环、校验目标 `approved && !deleted`；与现有 doc diff：删除不在新列表的、`set` upsert 新增/变更。
- `relationsForCat(db, cat)`：查 `aId==cat._id`、`bId==cat._id`，取对方猫（`_.in`，不支持时逐条 `doc().get()`），过滤未通过/已删除，算显示类型，取封面 fileId，按类型顺序 + 名字排序。
- 清理：删猫/驳回待审猫时 `removeWhere` 关系；`reset` 清空。

### 5.4 看板（`lib/stats.js`）

```
getStats(scope) -> {
  scope, total, existing, adopted, missing, catStar,
  neuter: { all:{n,d,rate}, existing:{n,d,rate} },
  adoption: { n,d,rate },
  gender: { male:{n,pct}, female:{n,pct}, unknown:{n,pct} },
  month: { startAt, new, adopted, neutered, missing, catStar },
  breeds: [{breed, count}]
}
```

- `existing = max(0, total - missing - catStar)`；`existingNeutered = neutered && !missing && !catStar`。
- `monthStart(now)` 按 UTC+8 计算自然月起点；本月事件按各自时间戳 `>= startAt`。
- 百分比 `Math.round(n/d*100)`，0 分母为 0；品种只收非空 key 且 count>0。
- handler 分页 `where({status:'approved',deleted:false,...campus}).skip(n).limit(100)` 取全量后计算。

### 5.5 AI 快照（legacy）

`buildAiSnapshot(db)`：复用看板取数 + 关系批量解析，返回 `{generatedAt, stats, cats:[...]}`；明确不输出 location/photos/uploader/openid。**v2.14.0 起正式 AI 走 `ai-http` 的只读工具 + `ai-http/data.js` 白名单，本接口仅保留给旧客户端兼容，新 AI 不调用。**

## 6. 客户端设计

- **tabBar**：`app.json` **四 tab**（index/stats/ai/me）；新增 `images/icons/stats*.png` 与 `images/icons/ai*.png`；`utils/tabbar.js` 索引 0/1/2/3 为首页/数据/AI/我的；`tab.stats`、`tab.ai` 文案。开发版由 `utils/env.js` 指向 AI 开发环境（体验版/正式版仍指向生产），详见 `docs/ai/02-architecture.md` §14。
- **品种**：`utils/breeds.js`（组 + key 列表，与云端 `lib/breeds.js` 由 `scripts/check-breeds.js` 校验一致）；提交页两级 `multiSelector`。
- **关系**：提交页关系区（已选小卡 + 编辑弹层）；详情页关系模块，封面批量 `resolveTempUrls`；关系文案 `t('relation.'+type)`。
- **失踪**：`cat-card`、详情 chips 新增灰色 `tag-missing/chip-missing`；领养标签去掉喵星隐藏条件。
- **收藏**：`cat-card` 点赞右侧星 + 计数（`favoriteTotal/myFavorited`），事件 `favorite/unfavorite`；详情 `meta-row` 同样；新增 `pages/favorites`，`listFavorites` 拉数据，`onShow` 刷新；我的加入口。**v2.1**：收藏页增加纪念墙 tab 与搜索/筛选/排序，复用 `styles/list-toolbar.wxss`、`utils/filter-panel.js`、`utils/cat-list.js`，与首页视觉/逻辑一致。
- **看板**：新增 `pages/stats`（tab 页），范围 segmented、6 个模块、进度条 inline width、性别图标、本月 5 宫格、品种网格；下拉刷新。
- **筛选**：首页底部面板（**6 组** chips + 重置/完成），`utils/filter.js` 纯函数；筛选按钮红点。面板装配抽到 `utils/filter-panel.js`，首页/收藏页共用。
- **我的提交 / 审核中心（v2.3）**：`utils/submission-filter.js` 统一关键词 + 类型/状态/用户过滤；`pages/my` 混排三类提交 + 搜索/筛选；新增 `pages/my-submission` 提交详情/编辑入口；`pages/submit` 支持 `from=my` 全量编辑待审新猫（同一条记录重新提交）；`pages/photo-upload` 支持 `replacePhotoId` 原照片替换；`pages/audit` 改为扁平列表 + 类型/用户筛选。
- **我的提交照片状态（v2.8）**：`pages/my` 状态字典/筛选增加 `reviewed`（已审核），照片提交行按「有未审核 → 待审核，否则 → 已审核」展示；`.status-reviewed` 样式。
- **我的提交照片分组（v2.7）**：新增 `pages/my-photos`（照片提交详情：每张状态角标 / 多选 / 全选 / 删除所选 / 删除整条提交）；`utils/photo-review.js` 增加 `isDeletable` / `deletablePhotoIds`；`pages/my` 照片行改为分组条目（共 N 张）并跳新页，行内删除=删整组未通过照片；`pages/review` 照片墙角标区分「待审 / 已驳回」。
- **审核修复（v2.6）**：新增 `utils/chips.js`（显式 active 的筛选 chips 纯函数）、`utils/photo-review.js`（批量多选/全选纯函数）、`utils/batch-id.js`（批量上传批次号）；`pages/audit` 照片条目按组展示「共 N 张照片」并跳转多选审核；`pages/review` 照片审核改为多选网格（放大/全选/批量通过驳回/部分审核后保留剩余），审核详情上传者取真实上传者；`pages/my` 筛选 chips 同步修复；`pages/photo-upload` 同批上传带同一 `batchId`。
- **性能（v2.5）**：新增 `utils/async.js`（`withTimeout` / `mapWithConcurrency`）与 `utils/upload.js`（云存储上传超时兜底）；`utils/image.js` 改为逐级压缩（`submitPhotoOptions` / `galleryPhotoOptions`）；`utils/api.js` 增加 20s 调用超时；`app.js` 启动静默 `ping` 预热；`pages/submit` 选图后台上传 + 阶段提示 + 关系未改动不带 `relations`；`pages/photo-upload` 3 路并发上传。
- **提交删除 / 照片槽位（v2.4）**：`utils/photo-edit.js` 纯函数（`photoEditState` / `photoSubmitParams`）控制「原图格子 / 新图预览 / 添加入口 / 月份行」；`pages/my` 行内「删除」、`pages/my-submission`「删除提交」（均二次确认）；`pages/submit` 删光原照片后重新出现添加入口；服务端 `deleteMySubmission` 按类型撤回并下发 `canDelete`。
- **照片墙（v2.2）**：详情页照片墙按 3 行折叠（`utils/photo-month.js` 的 `collapsePhotos`，管理员 2 列/用户 3 列）；新增 `pages/gallery` 按月分组、月份多选筛选、`wx.previewImage` 放大；新增 `pages/photo-upload` 独立上传页（月份 + 最多 9 张 + 上传结果后返回），详情页只保留「上传照片」入口；新建猫表单内仍有月份 picker；审核页展示 `takenMonth`。
- **用户搜索**：用户页搜索框 + 角色 chips；`utils/user-filter.js` 纯函数。
- **样式**：`app.wxss` 增加星色/灰标签/进度条颜色变量；卡片元信息行允许 wrap。
- **资源**：`scripts/gen-assets.py` 新增星形（空心灰/实心黄）、数据 tab 图标、未知性别图标。
- **i18n**：新增约 100 个 key（品种 40、关系 7、表单/筛选/看板/收藏/搜索/错误），zh/en 同步。

## 7. 部署与迁移

- 云函数部署后，owner 在「用户管理 → 配置」点「初始化新集合」调用 `ensureCollections`（owner-only，幂等）；或控制台手动创建。
- 新集合权限「所有用户不可读写」；建议索引：`cat_relations(aId)`、`cat_relations(bId)`、`cat_favorites(userId,createdAt)`、`cat_favorites(catId)`。
- 不直接跑 `seed` 覆盖生产；演示前先确认库内容。
- 体验版版本号 1.0.5；上传前再次向 owner 确认。

## 8. 开发计划

### PR 拆分

1. **PR-A docs**：本 PRD；设计文档 v1.8（action/投影/数据模型/权限/变更记录）；acceptance F26–F45 骨架。
2. **PR-B api**（`cloudfunctions/api/**`）：`lib/breeds.js`、`lib/relations.js`、`lib/stats.js`、`lib/ai-context.js`；改 `project.js`/`cat-edit.js`/`cats-util.js`/`bootstrap.js`/`seed-data.js`/`index.js`；新增 `handlers/favorites.js`、`handlers/stats.js`、`handlers/ai.js`、`handlers/maintenance.js`；改 `handlers/cats.js`/`cats-admin.js`/`seed.js`；新增单测。
3. **PR-C miniprogram**（`miniprogram/**`、`scripts/gen-assets.py`、`scripts/check-breeds.js`、CI）：tabBar/图标/工具/组件/页面/i18n/样式。
4. **PR-D docs-final**：验收 F26–F45 + 截图、README/PROJECT-HANDOFF/final-report 更新。
5. **PR-E v2.1**（2026-11-17）：首页筛选 +失踪/+返回喵星；收藏页纪念墙/搜索/筛选/排序；共享 `styles/list-toolbar.wxss`、`utils/filter-panel.js`、`utils/cat-list.js`；`listFavorites` 增加 `sort`；验收 F46–F48。
6. **PR-F v2.2**（2026-11-17）：照片墙 3 行折叠 + `pages/gallery` 按月分组/筛选/放大；`Photo.takenMonth` + 上传/提交月份选择；审核可见；`backfillPhotoMonths` 存量迁移；验收 F49–F51。
7. **PR-G v2.3**（2026-11-17）：我的提交详情/全量编辑/同记录重提 + 搜索筛选；审核中心扁平列表 + 类型/用户筛选；移除初始化按钮并部署前自动初始化；验收 F52–F54。
8. **PR-H v2.4**（2026-11-17）：待审提交照片单槽位（删光原图后可重选，不能追加第二张）；提交者可删除待审/被驳回提交（新猫整条删、待审编辑撤回、待审照片删单张）；验收 F55–F56。
9. **PR-I v2.5**（2026-11-17）：重新提交/上传照片性能优化——逐级压缩、选图后台上传、阶段提示、超时兜底、批量并发、启动预热、服务端并行校验；验收 F57。
10. **PR-J v2.6**（2026-11-18）：审核修复——待审照片仅上传者可见（管理员只在审核中心看）、一次提交多张照片批量审核（多选/全选/放大/部分审核保留剩余）、审核中心与我的提交筛选 chips 高亮/切换修复、审核详情上传者昵称取真实上传者；验收 F58–F61。
11. **PR-K v2.7**（2026-11-18）：我的提交照片分组——同一次上传合成一条、照片状态角标、未通过可多选删除、已通过不可删/不能整组删、删除后审核中心同步；驳回改为保留 rejected 状态；验收 F62–F63。
12. **PR-L v2.8**（2026-11-18）：我的提交照片提交状态只保留「待审核/已审核」两态，全部审完仍保留在列表；筛选增加「已审核」；验收 F64。
13. **PR-M v2.9**（2026-11-18）：并发上传丢照片修复——`uploadPhoto` 原子 `$push` 追加照片；photos 写路径（审核/删除/替换/编辑提交）统一乐观锁重试；上传页重试复用 batchId；验收 F65。
14. **PR-N v2.10**（2026-11-18）：详情页「查看全部」按钮常显；照片墙管理员批量删除（选择模式/全选/取消全选/删除确认/普通用户不可见）；新增 `deletePhotos` action 与客户端选择纯逻辑；验收 F66。
15. **PR-O v2.11**（2026-11-18）：未登录入口收紧——「我的」未登录标题「登录」+ 隐藏 tabBar；登录页未登录隐藏返回箭头与 tabBar；登录后恢复；抽 `utils/access.js` + `syncTabBarVisibility`；验收 F67。
16. **PR-P v2.12**（2026-11-18）：移除「待审编辑」审核流程——非管理员禁止修改已通过档案、审核中心/我的提交只剩新猫/照片两类、删除 pendingEdit 读写与审核详情 edit 模式；保留 v2.3 历史记录并注明回滚；验收 F68。
17. **PR-Q v2.13**（2026-11-18）：性格标签 5 → 12（新增粘人/高冷/怕人/活泼/慵懒/好奇/会凶），每只猫最多 4 个且超限 `err.cat.tagsTooMany`；新增 `scripts/check-tags.js` 校验客户端/服务端/双语一致并接入 CI；同版本修复审计问题（§3.12）；验收 F69–F70。

### 顺序

PR-A 冻结契约 → PR-B 与 PR-C 并行 → 联调 → PR-D → 部署/验收。时间目标：11-17 晚完成契约与后端核心；11-18 完成前端与联调；11-18 晚/11-19 早部署、截图、验收。

## 9. 测试与验收

### 9.1 自动化

- `cd cloudfunctions/api && node --test tests/*.test.js`：v2.0 后 350 条，v2.1 后 362 条，v2.2 后 378 条，v2.3 后 389 条，v2.4 后 406 条，v2.5 后 425 条，v2.6 后 447 条，v2.7 后 456 条，v2.8 后 **457 条**、v2.9 后 **462 条**、v2.10 后 **474 条**、v2.11 后 **478 条**、v2.12 后 **477 条**、v2.13 后 **496 条**、v2.13.1 后 **499 条**、v2.13.2 后 **517 条**、v2.13.3 后 **535 条**、v2.13.4 后 **559 条**、v2.13.5 后 **562 条**、v2.13.6 后 **574 条**、v2.14.0 后 **599 条**（另 `ai-http` **63 条**）全过（v2.2 新增 16 条照片相关；v2.3 新增 11 条：我的提交 items/详情/编辑重提/照片替换 + 客户端提交筛选 + 原有照片禁止新增的回归；v2.4 新增 17 条：删图后重选/槽位上限/删除提交三类归属与状态校验/客户端照片槽位纯函数；v2.5 新增 19 条：压缩逐级/不回调超时兜底、上传超时、云函数调用超时、并发执行；v2.6 新增 22 条：待审照片可见性（普通/管理员/上传者/audit 入口/用户表读失败兜底）、batchId 校验与分组、getPhotoReview/reviewPhotos 权限/部分审核/全审完/封面回退/文件清理、筛选 chips 高亮回归、批量多选纯逻辑、批次号格式；v2.7 新增 9 条：我的提交照片分组/状态计数/canDelete、getMyPhotoSubmission 权限与状态、批量删待审+已驳回、混入已通过整批拒绝、待审新猫照片不可单删、已驳回照片公开页不可见；v2.8 新增 1 条：照片提交两态与「已审核」筛选只命中 reviewed，不误命中已通过/已驳回；v2.9 新增 5 条：普通用户/管理员 9 张并发上传全落库、审核/删除/替换与并发上传交错不丢照片（内存假 db 加读写延迟稳定复现竞态）；v2.10 新增 12 条：`deletePhotos` 批量删多张/封面回退/文件清理/普通用户 FORBIDDEN/空选择/猫不存在/部分 id 不存在幂等/与并发上传交错，以及客户端选择纯逻辑勾选/全选/取消全选/已选判断；v2.11 新增 4 条：我的页标题 key、tabBar 显隐、登录页返回箭头、Node 环境 sync 不抛错；v2.12 移除 3 条过期用例（applyPendingEdit/待审编辑驳回/新提编辑清理由），新增 2 条：历史 pendingEdit 不再进审核中心/我的提交、reject 不再处理历史 pendingEdit；v2.13 新增 6 条：标签注册表 12 个 key/顺序/上限 4、原有 5 key 兼容、新标签可翻译、上限超限 `err.cat.tagsTooMany`；另新增 13 条审计修复回归：布尔归一、关系失败不半写、提交人字段、照片删除幂等、删除 vs 通过并发、approve 同名复查、单张删除封面回退/文件清理、图片体积未测得不误判、搜索不区分大小写、审核中心 unknown 筛选、UNAUTHORIZED 跳转开关、tabBar Node 守卫）。
- 新增单测：关系（pair/inverse/双向/校验/显示）、收藏（幂等/计数/列表/权限）、看板（口径/两套分母/月界/品种）、AI 快照、品种白名单/互斥/时间戳、投影、种子/reset、ensureCollections、客户端筛选/用户筛选纯函数。
- `node scripts/check-i18n.js`：0 错误，zh/en 各 **543** key（v2.9 新增 `err.common.busy`；v2.10 新增照片墙选择/批量删除/查看全部文案与 `err.photo.noSelection`；v2.12 移除待审编辑相关 7 个 key；v2.13 新增 7 个 `tag.*`、`err.cat.tagsTooMany`、`photo.processing`、`photoUpload.uploadFor`，并删除孤儿 `err.cat.notApproved`）。
- `node scripts/check-breeds.js`：云端/客户端品种 key 完全一致，且每个 key 双语存在。
- `node scripts/check-tags.js`：性格标签客户端/服务端 key 与顺序一致、`MAX_TAGS` 一致、`tag.<key>` 双语齐全且无孤儿 key。
- 全部 JS `node --check`；CI 加 check-breeds / check-tags。
- 开发者工具自动化：首页卡片、筛选、详情关系、编辑表单、看板范围、收藏页、用户搜索、照片槽位重选、删除提交与审核中心联动、筛选 chips 即时高亮、照片分组批量审核（全选/部分通过/剩余继续待审）、审核详情真实上传者、v2.9 真实云函数并发验证（9 个并发上传全落库、审核与上传并发不丢照片、19 个并发删除全部成功）；截图 `docs/demo/v2-*.jpg` / `docs/demo/v2-5-*.jpg` / `docs/demo/v2-7-*.jpg` / `docs/demo/v2-9-concurrent-upload.jpg` / `docs/demo/v2-10-*.jpg` / `docs/demo/v2-11-*.jpg`。

### 9.2 功能验收 F26–F45

| 编号 | 验收点 |
|---|---|
| F26 | 新建/编辑可选品种（含未知）；列表/详情在性别右侧显示浅绿品种标签；未知不显示；中英正确 |
| F27 | 新建猫加关系；A 设 B 为爸爸 → B 显示「孩子/儿子」；B 改 A 为妈妈 → A 侧自动对应；无自环/重复 |
| F28 | 关系区在出没地点下方、照片上方；头像/名字/关系三行换行正常；点卡片进对方详情 |
| F29 | 失踪灰色标签仅 true 显示；失踪与喵星互斥（前端+服务端）；领养+喵星同时显示 |
| F30 | 性别/品种/绝育/领养/**失踪**/**返回喵星** 多选组合；与搜索、校区 tab 叠加；清空恢复；空态 |
| F31 | 用户搜索匹配昵称/用户名/微信号；边输入边筛，删字恢复 |
| F32 | 角色筛选（全部/总管理员/管理员/普通用户）与搜索叠加 |
| F33 | 看板 tab 在首页和我的之间；三范围切换；概览 5 数正确 |
| F34 | 绝育浅绿/深绿进度条、`n/总数`、右侧比率；现存分母排除失踪+喵星 |
| F35 | 领养蓝色进度条、`n/总数`、比率 |
| F36 | 性别公/母/未知图标 + 数量 + 占比 |
| F37 | 本月 5 项按时间戳正确；月初边界正确 |
| F38 | 品种分布只显示有猫的品种，数量降序；未知不显示 |
| F39 | 列表/详情星形收藏，收藏数正确；未登录跳登录 |
| F40 | 我的收藏入口；页顶总数；西土城/沙河/**纪念墙**切换；卡片/详情与首页一致 |
| F41 | 详情取消→返回消失；未返回可点回；列表取消立即消失 |
| F42 | 只读 AI 助手（v2.14.0）：第 4 个 tab、会话列表/多会话/删除、SSE 真流式、停止/复制/引用/来源、手动+自动压缩、错误态与 i18n、常开无开关；数据问答/评论/照片统计/本人数据/联网来源正确；`getAiSnapshot` legacy 无敏感字段 |
| F43 | 新增文案 zh/en 完整，切换即时生效 |
| F44 | 回归 F1–F25 关键流程 |
| F45 | 空态/错误态/加载态：无猫、无收藏、无用户、网络失败可重试 |
| F46 | 首页筛选新增「失踪」「返回喵星」两组（已/未），可与搜索、校区 tab、其它筛选叠加；收藏页面板 6 组完全一致 |
| F47 | 收藏页新增「纪念墙」tab：只显示已收藏的喵星猫；灰卡/角标与首页一致；无数据显示「纪念墙上还没有猫咪」 |
| F48 | 收藏页搜索、筛选、排序与首页完全一致；排序切「最新」后服务端按 `createdAt` 重排；切 tab/切语言后条件保留 |
| F49 | 详情页照片不超过 3 行；正好 3 行无展开按钮；超过 3 行只显示 3 行 + 「展开全部 N 张」，点击进入照片墙页；占位图不进入照片墙 |
| F50 | 照片墙顶部显示猫名/总张数；照片按月份从今到过去分组，标题「2026年11月」；点图可放大；顶部月份 chips 可多选/全部 |
| F51 | 详情「上传照片」进入独立上传页：选拍摄月份 + 最多 9 张 + 上传后成功/待审提示并返回；新建猫上传可选拍摄月份（缺省本月）；照片落在对应月份；管理员审核能看到拍摄月份；存量照片已迁移到本月 |
| F52 | 我的提交列表混排新猫/照片两类，带类型与状态；搜索猫名/提交人 + 类型/状态筛选；筛选空态正确；无「待审编辑」类型 |
| F53 | 待审/被驳回的新猫可查看完整提交内容并编辑全部字段/关系/照片；保存后同一条提交变为 pending，管理员审核中心不新增条目；待审照片可原地替换且 photoId 不变 |
| F54 | 审核中心改为扁平列表，每条开头有类型徽标；搜索猫名/提交人；按审核类型与提交用户筛选；新猫/编辑可直接通过/驳回，照片可进详情审核；用户管理不再显示「初始化新集合」按钮 |
| F55 | 待审新猫照片槽位：有原图只能更换/删除；**删光原图后重新出现添加入口**，可再选 1 张；保留原图又传新图被拒（服务端兜底）；任何时刻照片 ≤1 张 |
| F56 | 提交者可删除自己的待审/被驳回提交：列表行「删除」+ 详情页「删除提交」均二次确认；新猫整条删除（关系/照片文件清理）、待审照片仅删该张；删除后管理员审核中心与红点不再包含；已通过不可删（v2.12 起含历史 pendingEdit 的已通过档案也不可删） |
| F57 | 提速与兜底：选图后立即后台压缩上传并在预览下显示状态；重新提交/添加猫咪在照片已就绪时 ≤3s 完成（模拟器实测 2.7s，优化前 15–40s）；1.45MB 测试图压缩后 115–263KB（优化前 1.08MB）；批量上传 3 路并发；压缩/上传/云函数任一不回调时按超时提示重试，不出现永久「加载中」 |
| F58 | 待审照片可见性：普通用户上传待审照片后，**只有上传者本人**在猫咪详情/照片墙能看到（带「待审」角标）；其他普通用户、管理员、创建者公开页面都看不到；管理员只在审核中心能看到并审核 |
| F59 | 一次提交批量审核：同批上传的多张照片在审核中心合成一条「添加照片 · 共 N 张照片」；详情页可勾选/全选/取消全选、点「放大」看大图；选中的照片一次通过或驳回，未选中的继续待审；全部审完条目从列表消失；历史无 batchId 的照片按猫+上传者合并 |
| F60 | 筛选 chips：审核中心（类型/提交用户）与我的提交（类型/状态）点击后**高亮立即切换**且列表按新条件过滤；不再出现「选了某类型列表还是全部」「点半天切不过去」；chip 热区足够大 |
| F61 | 审核详情上传者：显示照片真实上传者昵称（按 uploaderId 解析 users），不再出现「别人上传却显示当前管理员/乐乐饲养员」；用户未设昵称时显示系统生成的「铲屎官_xxxx」 |
| F62 | 我的提交照片分组：一次上传的多张照片合成一条「添加照片 · 共 N 张照片」，点进去看每张；已通过/已驳回有漂浮角标，待审无角标；底部显示已通过与已驳回数量 |
| F63 | 照片删除规则：未审核/已驳回可单选/多选/全选删除；已通过不可删（点击看大图）；只要有一张已通过则不能整组删、只能逐张删未通过；完全没有已通过时可直接删除整条提交；删除待审照片后审核中心条目同步消失，删除已驳回照片文件一并清理 |
| F64 | 照片提交只有「待审核 / 已审核」两种状态：还有未审核照片 → 待审核；全部审核完（通过或驳回）→ 已审核；全部审完的批量上传仍保留在列表；历史单张已通过照片不堆列表；状态筛选有「已审核」且不会误命中原有的已通过/已驳回条目 |
| F65 | 一次提交上传 9 张照片，详情页显示 9 张（普通用户/管理员/创建者都一致，不再出现 9 传 8）；并发上传时普通用户 9 张全部待审、管理员 9 张全部通过且封面有效；审核/删除/替换照片与并发上传交错后照片不丢、状态正确；上传页部分失败重试沿用同一 batchId（审核中心仍是一条提交） |
| F66 | 详情页照片区最多 3 行，但不满 3 行（含仅 1 张）时照片下方也有「查看全部 N 张」按钮，点击进入按月分组照片墙；照片墙仅管理员/创建者可见「选择」按钮，进入选择模式后可逐张勾选/取消、全选/取消全选（跟随月份筛选），底部「删除所选」在未选照片时置灰不可点、选了之后可点并弹出确认框，确认后批量删除；删除后封面回退、文件清理、列表/详情同步；普通用户看不到选择入口且接口 FORBIDDEN |
| F67 | tabBar 为 4 个（首页/数据/AI/我的）。未登录时「我的」页标题为「登录」且 tabBar 收起；登录页未登录时无返回箭头/无 tabBar；登录成功后回首页、4 tab 恢复；退出登录直接进登录页且无法绕过；**未登录访问 AI/数据 tab 或深链一律 `reLaunch` 登录页，AI 接口无 token 返回 `UNAUTHORIZED`**；已登录时一切正常 |
| F68 | 审核中心与我的提交只有「添加新猫 / 添加照片」两类，无「待审编辑」徽标/筛选；普通用户（含猫的提交者）调 `updateCat` 已通过档案 → FORBIDDEN，管理员编辑仍直接生效；历史 `pendingEdit` 数据不投影、不计数、不进审核、不可撤回；审核详情页无 edit 模式 |
| F69 | 性格标签 12 个（亲人/粘人/高冷/害羞/怕人/温顺/胆小/会凶/活泼/慵懒/好奇/贪吃），顺序固定，中英双语；每只猫最多 4 个，第 5 个前端只 toast 不写入、服务端返回 `VALIDATION err.cat.tagsTooMany`；原 5 个 key 的猫显示/编辑/保存不回归；`check-tags` 能发现客户端/服务端/词典/上限任一不一致 |
| F71 | AI 隐私/只读不变式：location/用户信息/他人收藏点赞/提交审核/照片文件零泄漏；AI 期间现有 7 个业务集合无任何写入；admin/owner 提问与普通用户同视图；提示注入不越权 |
| F72 | AI 评测门槛：E4/E6/E7 硬门槛通过，事实正确率 ≥90%、引用 ≥95%、拒答 100%；评测报告归档 `docs/demo/ai-eval-*.md`；评测数据按 `aiFixture` 清理 |
| F70 | 审计修复不回归：提交者删除与管理员通过并发时不误删已通过档案、删除幂等；单张删照片封面回退 + 云存储文件清理；状态位布尔归一（字符串/数字不能伪装 true）；编辑提交/管理员改名/审核通过都做同校区同名查重；我的提交可按提交人搜索；审核详情切语言保留照片勾选；图片过大/处理中文案正确；首页/收藏搜索不区分大小写；token 失效时首页静默登录自愈不被登录页打断 |

### 9.3 完成定义

- PR-A～D self-merge；CI 绿；单测/i18n/语法/品种一致性全过。
- 云函数部署成功；两个集合创建；权限正确；日志无异常。
- 自动化 + 手工 F26–F70 通过并截图。
- README / PROJECT-HANDOFF / acceptance / final-report 更新。
- 体验版 1.0.5 上传并确认（上传前单独确认）。

## 10. 风险与假设

- 关系只存规范关系、读时推导，用纯函数 + 三性别表测试避免双写遗漏。
- 看板口径固定：现存 = 总数 − 失踪 − 喵星；领养仍算现存；领养/失踪/喵星可重叠。
- 列表/关系/收藏 100 条上限沿用；看板统计走分页取全量。收藏超过 100 只时列表只取 100 条、`total` 以 100 封顶，排序也只在这 100 条内生效（演示数据远小于上限）。
- 收藏计数固定 `_id` 去重 + 原子 inc + 负数兜底；极端并发仍可能轻微漂移。
- 存量数据无品种/时间戳，需管理员补录；种子数据只用于演示。
- 体验版上传需 owner 在开发者工具确认。
- 假设：关系目标含失踪/喵星、可跨校区；一对猫一条关系；收藏需登录；筛选客户端执行；收藏页排序支持 `likes`/`newest`（默认 likes）；未知品种不展示不统计；普通用户新建可填品种/关系/失踪。
- v2.1 变更：首页筛选 4 → 6 组；收藏页新增纪念墙 tab、搜索、筛选、排序；`listFavorites` 增加 `sort` 入参；共享样式 `styles/list-toolbar.wxss`、筛选装配 `utils/filter-panel.js`、列表查询 `utils/cat-list.js`。
- v2.13.6 变更：第二轮复查修复——云函数 updateCat 并发同名写后复查、submitCat 关系回滚清残留、reconcile 未知读 fail-closed、deleteAccount 撤回 pending/rejected 照片/复核失败处理、fetchAll 固定 _id 排序、listComments 猫校验、批量评论软删循环；小程序首页静默登录防静默换号、首页错误态/重试、首页/收藏/详情点赞刷新竞态、收藏连点守卫、详情评论/审核上传者昵称 i18n、预览下标、my-photos 重试、编辑页下拉刷新丢弃确认。单测 574/574，i18n 554/554。
- v2.13.5 变更：点赞数据治理——种子猫 likeTotal 归 0；新增 reconcileLikes/reconcileFavorites/cleanupDeletedCatComments（owner-only、幂等、并发安全）；deleteCat 级联清点赞/收藏/评论并归零计数；deleteAccount 点赞/收藏分页全量并按实际删除原子回补；like/unlike、favorite/unfavorite 失败补偿。单测 562/562。
- v2.13.4 变更：全项目复查修复——服务端 approve 并发同名回滚、updateCat 局部字段写/仅已通过档案、注销 rejected 级联、照片删除幂等与数量上限、INTERNAL 错误码、读侧布尔归一、uploadPhoto 投影、>100 提交人昵称；客户端我的提交刷新重置预览/加载序号/超时结果不确定不删文件/stale 自动刷新、管理员编辑加载门禁、关系弹层竞态、审核/列表/详情错误重试、删猫文案、预览下标、多照片月份；门禁 hardening（check-i18n 动态来源 + 运行时冒烟 + ACTIONS 契约 + client utils 测试）。单测 559/559，i18n 551/551。
- v2.13.3 变更：服务端审计修复——`lib/cloud-files.js` 删除前扫描 `cats.photos` 引用（fail-closed，修复可删除他人照片文件的高危路径）；`getMySubmission`/`updateMySubmission` 增加 `photosVersion` CAS 与 `keepPhotoIds` 白名单校验（旧客户端可省略）；历史 >1 张待审照片重新提交时收敛；待审照片不再设封面；`replaceMyPendingPhoto` 补旧文件清理、投影返回、已审核 CONFLICT；`deleteMySubmission` 两阶段删除 + 幂等；`listPending`/`countPending`/`listMySubmissions` 分页取全量；客户端失败上传清理。新增 17 条服务端回归 + 1 条客户端用例（535/535），i18n 546/546。
- v2.13.2 变更：「我的提交」照片移除修复——`utils/photo-edit.js` 新增 `photoRemovePatch`：换图预览中点「移除」= 丢弃新图并删除被替换的原照片，槽位清空后回到「+ 选择照片」入口（修复「删掉新图后旧图又露出来」），槽位清空时拍摄月份重置本月；同轮修复编辑页加载竞态（加载完成前可先选图 → 提交必报 `err.photo.replaceOnly`）、加载失败仍可提交（空 keepPhotoIds/relations 会清原照片与关系）、下拉刷新误调 `getCat`、`onUnload` 不清理未提交上传、上传阶段文案不更新、`onRemovePhoto` 缺 busy 守卫、切语言原照片月份标签不刷新、`canEdit=false` 仍可提交；新增页面 handler 接线测试 13 条 + 纯函数测试 5 条（517/517）。纯客户端改动，云函数无需重新部署。
- v2.13.1 变更：并发取消赞修复——`handlers/cats.js` 的 `unlike` 从「读-改-写」改为「条件自减 + 冲突重读」：以读到的 `count` 作为 `where` 条件更新 `count-1`，只有 `updated===1` 才扣 `likeTotal`；同一用户两个请求同时取消最后一个赞时只有一个命中，另一个重读后直接返回，不再出现「个人计数归零但 likeTotal 永久 +1」。不回补历史已偏高的计数。新增 3 条并发/冲突回归用例（499/499）。
- v2.13 变更：性格标签 5 → 12——`utils/tags.js` 的 `TAG_DEFS` / `MAX_TAGS=4` 与服务端 `seed-data.TAG_KEYS` / `cat-edit.MAX_TAGS` 同步扩展，新增粘人/高冷/怕人/活泼/慵懒/好奇/会凶，保留原 5 个 key（老数据零迁移）；提交页选满 4 个后再点只 toast 不写入，服务端超限返回 `VALIDATION err.cat.tagsTooMany`（不再静默截断）；新增 7 个 `tag.*` 与 `err.cat.tagsTooMany`（i18n 542），`form.tagHint` 改为「最多选 4 个」；新增 `scripts/check-tags.js` 校验客户端/服务端/双语一致并接入 CI；同时修复审计问题：并发删除保护与幂等、单张删除封面回退 + 文件清理、状态位布尔归一、改名/通过同名查重、我的提交提交人字段、审核详情切语言保留勾选、UNAUTHORIZED 静默登录、搜索大小写、i18n 缺 key 等（见 §3.12）。
- v2.12 变更：移除「待审编辑」审核流程——`updateCat` 改为仅管理员（普通用户/甚至提交者都 FORBIDDEN）；删除 `pendingEdit` 的后端写入/合并/驳回/撤回与 client 回填，`listPending`/`countPending`/`getMySubmission`/`listMySubmissions`/`deleteMySubmission` 不再产生或处理 edit 类型；审核中心与「我的提交」类型筛选只剩新猫/照片；`review` 页删除 edit 模式、`my-submission` 页删除编辑入口；历史 `pendingEdit` 数据一律忽略（不投影/不计数/不进审核）；i18n 删除 7 个编辑相关 key，测试相应调整并新增 2 条历史数据回归。
- v2.11 变更：未登录入口收紧——`pages/me` 未登录时导航标题「登录」（`navTitleKey`）并 `syncTabBarVisibility(false)` 收起 tabBar，登录后恢复「我的」+ tabBar；`pages/login` 未登录时隐藏返回箭头（`showBack=false`）并防御性隐藏 tabBar，登录成功 reLaunch 首页恢复；`pages/index`/`pages/stats` onShow 主动显示 tabBar；退出登录直接 reLaunch 登录页；新增 `utils/access.js`、`tabbar.syncTabBarVisibility`，4 条单测。
- v2.10 变更：详情页「查看全部」按钮只要有照片就显示（≤3 行文案「查看全部 N 张」，>3 行仍为「展开全部 N 张」）；照片墙新增管理员/创建者批量删除：`pages/gallery` 选择模式（勾选/全选/取消全选/底部删除条，未选置灰）、确认框、`deletePhotos` action（乐观锁 + 封面回退 + 文件清理 + 幂等跳过）、`utils/photo-select.js` 选择纯函数、`err.photo.noSelection` 文案；普通用户无入口且服务端拒绝；新增 12 条单测。
- v2.9 变更：并发写照片丢数据修复——`uploadPhoto` 用 `db.command.push` 原子追加照片 + `photosVersion` 原子自增；`lib/cat-store.js` 提供照片写路径的乐观锁（`mutateCat`）与追加助手（`appendPhoto`）；审核/删除/替换/编辑提交/审核通过驳回全部改为带版本条件写回并在冲突时重试；`lib/cats-util.js` 新增写侧封面回退 `nextCover`；上传页部分失败重试复用同一 `batchId`；新增 `err.common.busy` 文案与 5 条并发回归测试。
- v2.8 变更：「我的提交」照片提交状态收敛为两态——`listMySubmissions` 照片组 `pending`（还有未审核）/`reviewed`（全部审完，且批量上传的组审核完成后仍返回）；历史单张组仍只在待审/已驳回时返回；`pages/my` 增加「已审核」状态与筛选 chip；新增 1 条筛选回归单测。
- v2.7 变更：我的提交照片分组——`pages/my` 照片行按 batchId 合并（共 N 张）并跳转 `pages/my-photos`；详情页每张显示已通过/已驳回角标、多选/全选删除未通过照片、整组删除按钮在无已通过时可用；服务端 `listMySubmissions` 照片分组 + 新增 `getMyPhotoSubmission` + `deleteMySubmission` 支持 photoIds 批量删未通过照片（已通过拒绝、文件清理）；照片「驳回」改为置 rejected 保留给上传者处理；新增 9 条单测。
- v2.6 变更：审核修复——待审照片仅上传者本人可见（`photoVisible` + `getCat({audit:true})` 管理员审计入口）；`uploadPhoto` 批次号 + `listPending` 照片分组 + `getPhotoReview`/`reviewPhotos` 批量审核；筛选 chips 显式 active（`utils/chips.js`）修「高亮慢一拍」；审核详情按 uploaderId 解析上传者昵称；新增 22 条单测。
- v2.5 变更：重新提交/上传照片性能优化——`utils/image.js` 逐级压缩（提交单张 ≤1280/250KB/700KB，批量 ≤1600/350KB/800KB）、选图后台上传 + 阶段提示、`utils/async.js` 超时与并发、`utils/upload.js` 上传超时、`utils/api.js` 20s 调用超时、`app.js` 启动预热、`pages/photo-upload` 3 路并发、`submitCat` 查重与关系校验并行；新增 19 条单测。
- v2.4 变更：待审提交照片改为单槽位（删光后可重选、不能追加第二张，`utils/photo-edit.js`）；新增 `deleteMySubmission` 与 `canDelete`，提交者可删除待审/被驳回提交（`pages/my` 行内删除、`pages/my-submission` 删除提交），删除后审核中心/红点不再出现；新增 17 条单测。
- v2.3 变更：我的提交支持查看/编辑/同记录重新提交（新猫、待审编辑、待审照片）；新增 `utils/submission-filter.js`；审核中心扁平列表 + 搜索/类型/用户筛选；移除用户侧「初始化新集合」按钮，集合在部署前由开发执行 `ensureCollections`（本次已确认存在）。
- v2.2 变更：详情照片墙 3 行折叠；新增照片墙页按月分组/多选筛选/放大；照片增加 `takenMonth`（YYYY-MM，缺省本月、不能晚于本月）；上传/新建猫可选拍摄月份；管理员审核可见；`backfillPhotoMonths` 已把存量 16 只猫 / 45 张照片补为 2026-11；照片墙排除占位图。
