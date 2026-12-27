# D5 设计图集 AC-5.1～AC-5.5 验收台账

- 日期：2026-12-24
- 核验人：软件公司-架构制图师（本单只做验收，未改图、未改 07）
- 验收依据：`docs/qa/w189-sunday-handover-20261223/PLAN.md:54-58`（AC-5.1～AC-5.5 原文）
- 核验对象：
  - `成果/08-设计图集/`（23 个文件）
  - `docs/diagrams/README.md`（登记表）
  - `成果/07-成果展示.html`（入口与主线矩阵）
  - `docs/qa/d5-design-atlas-20261224/SELF-CHECK.md`（本单新留存的 AC-5.4 证据）
- 环境：Windows；Python 3.12.10；Node v24.8.0
- 只读声明：本单未改业务代码、未改 PRD/specs/tasks、未勾 `tasks.md`、未 commit；未改 `成果/07-成果展示.html`、未改 `docs/diagrams/` 下的图；未重跑 `scripts/build-diagram-atlas.mjs`；未起容器栈、未重启服务、未构建、未压测、未开微信开发者工具。
- 判定口径：以交付副本 `成果/08-设计图集/` 为准；事实出处按「真实文件存在 + 行号在文件行数内」机械校验。结论只来自脚本与文本检索，不声称人工目视核对，不写「图已人工核对」「UML 已通过评审」。

## 一、判定总表

| AC | 判定 | 实测摘要 |
|---|---|---|
| AC-5.1 | 满足（零外部资源）；2 项字面口径待 PM 确认 | 23 个文件；`@import`/`fonts.googleapis`/`<script`/`<script src=`/`<link`/`<iframe`/`<img`/`<object`/`<embed` 均 0；外链 `href/src/url(http` 0。另有 5 处本机地址文本（非链接）、PNG 0 张、分组为 2 个分区 |
| AC-5.2 | 满足 | 8 类每类 ≥1：用例 1、类 1、时序 4、活动 1、状态 1、组件 1、部署 1、ER 1；4 条核心链路时序 4/4；11 HTML + 11 SVG 均在 |
| AC-5.3 | 满足（登记表与非空/文件行号校验）；语义逐条未取得 | README 11 行出处列全部非空（最短 299 字符）；`data-source` 513 属性 / 774 引用 / 130 个文件 / 959 次行号区间校验，缺文件 0、越界 0 |
| AC-5.4 | 满足 | 22 个 HTML 文件 × 2 个脚本 = 44 次实跑，全部 exit 0、findings 0；11 张图 HTML 禁止词 0 命中 |
| AC-5.5 | 满足 | 07 → 08 共 10 条链接，10/10 可达，缺失 0；9 个契约锚点 9/9 存在且大小写一致 |

补充校验（AGENTS 要求，非本单验收项）：

- `npx openspec validate --all --strict`：`Totals: 34 passed, 0 failed (34 items)`，exit 0。
- `node scripts/check-doc-consistency.mjs`：`PASS 19 / FAIL 0 / SKIP 3`，`无差异。`，exit 0。

## 二、AC-5.1：离线图集与零外部资源

### 2.1 目录产出（23 个文件）

`成果/08-设计图集/` 内：`index.html` 1 个 + 图 HTML 11 个 + 图 SVG 11 个，共 23 个。**PNG 为 0 个**。

- index 卡片：4 张核心时序在 `成果/08-设计图集/index.html:94-131`，7 张结构/行为图在 `:133-197`，每张卡都有「打开图（离线）」HTML 与「导出 SVG」两个链接，11 张全部列出。
- 源文件与副本 SHA-256 逐文件比对：HTML 11/11 SAME、SVG 11/11 SAME（本单收尾复测）。本单未重跑 `build-diagram-atlas.mjs`。
- index 的离线方式：CSS 内联于 `成果/08-设计图集/index.html:7-61`；无 `<script>`、无 `<link>`；页面自述「离线可开 · 零 script · 零外部资源」在 `:70`。

### 2.2 外部资源扫描（23 个文件全文）

| 检查项 | 命中数 |
|---|---|
| `@import` | 0 |
| `fonts.googleapis` | 0 |
| `<script`（含内联与 src） | 0 |
| `<script src=` | 0 |
| `<link` / `<link href` | 0 |
| `<iframe` / `<img` / `<object` / `<embed` | 0 |
| CSS `url(http` | 0 |
| `href`/`src` 指向 `http(s)://` | 0 |

- `xmlns="http://www.w3.org/2000/svg"` 出现在 21 个文件中，这是 SVG 命名空间声明，不是外链，不判风险；`index.html` 与 `components.html` 无此声明。
- `成果/08-设计图集/components.html` 有 5 处 `http://` **文本**，全部位于 `<code>` 内，无 `href`/`src`/`url()` 引用：
  - `:288` ×1 `http://127.0.0.1:8081/api/v1`（网关本地基址）
  - `:293` ×3 `http://127.0.0.1:5173`、`http://127.0.0.1:5173`、`http://localhost:5173`（H5 本地地址与 CORS 允许来源）
  - `:368` ×1 `http://127.0.0.1:8088`（assist 演示启动脚本注入地址）
- 结论：按「不得出现外部 CDN 或 `http(s)://` **外链资源**」口径，外部资源加载点为 0，满足；按「任意 `http(s)://` 字面」口径会报 5 处，但它们是本机演示地址的说明文本，不是外链。是否要改写成非 URL 字样，需 PM 定（改则动源图，本单不改）。

### 2.3 两项字面口径备注（不构成失败证据，待 PM 确认）

1. AC-5.1 写「按图类型分组列出全部图」。实际 index 分为 2 个分区——`index.html:94`「一、核心链路时序图」与 `:133`「二、UML 结构与行为图」；每张卡带类型标签，另有 8 类覆盖表 `index.html:86-89`。不是 8 个独立分区。
2. AC-5.1 写「SVG 优先，PNG 作兼容」。实际 SVG 11/11、PNG 0。若把 PNG 读作必须项，则需补 11 张 PNG；本单未补。

## 三、AC-5.2：8 类覆盖与核心链路时序

| 类别 | 张数 | 文件（HTML；同名 SVG 均在） | index 位置 / README |
|---|---|---|---|
| 用例图 | 1 | `use-case.html` | `index.html:135` / README `:22` |
| 类图 | 1 | `class-domain.html` | `:144` / `:30` |
| 时序图 | 4 | `sequence-login.html`、`sequence-order-pay.html`、`sequence-merchant-audit.html`、`sequence-assist.html` | `:96`、`:105`、`:114`、`:123` / `:24`、`:25`、`:27`、`:28` |
| 活动图 | 1 | `activity-order.html` | `:153` / `:31` |
| 状态图 | 1 | `state-order.html` | `:162` / `:29` |
| 组件图 | 1 | `components.html` | `:171` / `:23` |
| 部署图 | 1 | `deployment.html` | `:180` / `:26` |
| ER 数据模型图 | 1 | `er-cred.html` | `:189` / `:32` |

- 覆盖表：`index.html:86-89`，8 类张数依次为 1 / 1 / 4 / 1 / 1 / 1 / 1 / 1。
- 核心链路时序：`index.html:91` 写「4 / 4（已齐）」；4 张卡位于 `:96`、`:105`、`:114`、`:123`。四条链路分别为登录鉴权、下单支付、商户/证照审核、AI 助手动作帧（卡片标题见各卡 `h3`）。
- 文件存在性：`成果/08-设计图集/` 内 11 个 HTML 与 11 个同名 SVG 均存在。
- 判定：满足。

## 四、AC-5.3：登记表与事实出处

### 4.1 README 登记表逐行核验

- 登记表表头在 `docs/diagrams/README.md:19`；D5 图登记行为 `:22-32`，共 11 行，与 11 张图一一对应。
- 「事实出处」列 11/11 非空，逐行字符数（按行号 `:22`-`:32` 顺序）：299、404、631、929、715、1214、965、667、753、942、873。
- 「生成工具」列 11/11 为 `diagram-design 2.6.0`；「最近核对」列 11/11 为 `2026-12-24`（同在此 11 行）。
- `docs/diagrams/README.md:21` 另有一行 `architecture/gateway-filter-chain.html`，是 12-14 的旧图，不属本次 11 张图，其出处列也非空。

### 4.2 出处列引用的机械校验（补充证据）

对 `README.md:22-32`「事实出处」列反引号内的 `文件[:行[-行],...]` 引用做提取校验：

- 提取 134 条引用：84 条完整路径直接命中、42 条按仓库内唯一同名文件解析命中、8 条同名文件不唯一、无法机械消歧（`data.ts`、`application.yml`、`GlobalExceptionHandler.java`、`V2__trade_order_receiver.sql`、`V1__trade_schema.sql`、`V1__cred_schema.sql`、`V1__prod_schema.sql`、`V5__sku.sql`，各 1 条）。
- 缺文件 0 条；283 次行号区间校验全部落在文件行数内；7 条引用未写行号。
- 限制：反引号外的少量章节/行号标注未纳入；8 条歧义引用未消歧。因此这是引用存在性与行号范围的机械校验，不是逐字复核。

### 4.3 图内 `data-source` 的机械校验

对 11 个图 HTML 的 `data-source` 属性做提取校验：

- 513 个 `data-source` 元素，拆分后 774 条引用，涉及 130 个不同文件；959 次行号区间校验全部在文件行数内；缺文件 0、越界 0、全部引用均带行号。
- 每图 `data-source` 元素数：用例 69、类 34、登录时序 33、下单支付时序 42、商户审核时序 52、助手时序 47、状态 34、活动 97、ER 36、组件 42、部署 27（合计 513）；与 index 各卡片标注的「事实出处 N 条 data-source」11/11 一致。

### 4.4 未取得项（不得写成已核对）

- AC-5.3 后半句「图内每个节点与连线都能回溯到该出处，不得画不存在的服务、表、接口、字段」属于**语义正确性**。本单只验证了出处引用的文件存在与行号范围、登记表非空，**未逐条核对某个节点/连线是否真由该行内容支撑**，因此该项判定为「未取得（本单未做语义逐条复核）」，不写「已通过」。本单也不据此宣称「全图无编造」。

判定：登记表与出处列项满足；语义项未取得。

## 五、AC-5.4：diagram-design 产出、自检留存、禁止词

### 5.1 自检留存

- 证据文件：`docs/qa/d5-design-atlas-20261224/SELF-CHECK.md`（330 行）。
- 范围：11 张图 ×（源文件 + 图集副本）= 22 个 HTML 文件；每文件跑 `self_check.py` 与 `verify_geometry.py`，合计 44 次。
- 结果：22/22 文件 `self_check.py` exit 0；22/22 文件 `verify_geometry.py` exit 0 且 `Summary: 1 file(s) checked, 0 finding(s).`；44 次 stderr 全空；`exit≠0` 0 个、`findings>0` 0 个。
- 每份文件在 `SELF-CHECK.md` 中保留完整原始输出与 exit code；11 张图逐条列出，不只是总数。
- 生成工具：`README.md:22-32`「生成工具」列 11/11 为 `diagram-design 2.6.0`。

### 5.2 禁止词扫描（23 个文件）

| 词 | 11 张图 HTML | `index.html` |
|---|---|---|
| 图已人工核对 / 人工核对 | 0 | `:81` 同一否定句各 1 次（见下） |
| UML 已通过评审 / 已通过评审 / 评审通过 / 人工评审 / 已评审 / 人工核对通过 | 0 | `:81` 同一否定句含前两词各 1 次，其余 0 |
| 图表清晰美观 / 视觉已验收（新增可读性口径） | 0 | 0 |

- `index.html:81` 原句：「这<b>不等于</b>「图已人工核对」或「UML 已通过评审」——本页只陈述脚本自检结果与出处可回溯性。」这是否定式声明，不是结论词。11 张图 HTML 内这些词全部 0 命中。
- 判定：满足。

## 六、AC-5.5：07 入口、锚点与主线对应

`成果/07-成果展示.html` 指向 `08-设计图集/` 的链接共 10 条（9 个带锚点 + 1 个总入口），逐条实测：

| 07 行号 | 07 链接目标 | 主线/用途 | 目标在 index 的位置 | 结果 |
|---|---|---|---|---|
| `:181` | `08-设计图集/index.html#seq-login` | 登录 → 登录鉴权时序图 | `index.html:96` id=`seq-login` | 可达 |
| `:182` | `08-设计图集/index.html#use-case` | 首页 → 用例图 | `:135` id=`use-case` | 可达 |
| `:183` | `08-设计图集/index.html#components` | 一店一档 → 组件图 | `:171` id=`components` | 可达 |
| `:184` | `08-设计图集/index.html#seq-order-pay` | 下单 → 下单支付时序图 | `:105` id=`seq-order-pay` | 可达 |
| `:185` | `08-设计图集/index.html#state-order` | 订单列表/详情 → 订单状态机图 | `:162` id=`state-order` | 可达 |
| `:186` | `08-设计图集/index.html#er-cred` | 红黑榜 → ER 数据模型图 | `:189` id=`er-cred` | 可达 |
| `:187` | `08-设计图集/index.html#deploy` | 我的 → 部署图 | `:180` id=`deploy` | 可达 |
| `:188` | `08-设计图集/index.html#seq-assist` | AI 助手 → 动作帧时序图 | `:123` id=`seq-assist` | 可达 |
| `:189` | `08-设计图集/index.html#seq-merchant-audit` | 商户 OCR → 商户/证照审核时序图 | `:114` id=`seq-merchant-audit` | 可达 |
| `:227` | `08-设计图集/index.html` | 图集总入口 | `index.html` 文件存在 | 可达 |

- 9 个契约锚点：9/9 在 index 中存在，`id` 大小写一致；无缺失、无大小写不符。
- index 共有 11 个 `id`；除 9 个契约锚点外另有 `class-domain`（`:144`）与 `activity-order`（`:153`），未被 07 矩阵直接链接，但可在 index 页面内打开。
- 07 `:121-134` 的锚点契约注释与 index 的 `id` 一致；`:177` 图例/表头含「对应设计图（AC-5.5）」；`:181-189` 九行每行都有对应图链接；`:227` 有图集总入口。
- 判定：满足。

### 07 侧遗留（本单不改，列 PM 决定）

- `07:181-189`「图册证据」列 9 行仍全部是 `<span class="todo">待填</span>`。
- `07:227` 图集总入口后仍写「（<span class="todo">待 P3-a 12-25 晚 – 12-26 上午产出</span>）」——与当前已产出不符。
- `07:164` 声明「标有 待填 的位置…在此之前不许把本页当作交付结论引用」；`:308` 声明本页为骨架。这些是 07 自身状态，不影响 AC-5.5 的入口与链接可达性判定，但影响 07 作为交付页的完整性，需 PM 决定是否/何时填。

## 七、未决事项与待 PM 决定（汇总）

1. **AC-5.1「http(s)://」口径**：`components.html` 5 处本机地址文本（`:288`、`:293`、`:368`）是否为字面禁用范围。按「外链资源」口径满足；若 PM 要求字面零 `http://`，需改源图并重建（本单未做）。
2. **AC-5.1 PNG/分组**：PNG 0 张；index 为 2 分区 + 类型标签。是否按字面补 PNG 或改为 8 分区，请 PM 定。
3. **07 待填与过期文案**：`:181-189` 图册证据列、`:227` 的「待 P3-a 产出」、`:164`/`:308` 骨架声明。本单不改 07。
4. **AC-5.3 语义复核**：节点/连线与出处语义是否逐条成立，本单未取得；若要求强结论，需另行逐图复核或提供此前出图时的语义核对记录。
5. **index 自检入口**：`index.html:201` 写「自检输出以各次交付回执里的实测命令结果为准」。现已有 `SELF-CHECK.md` 可引用；是否在 index 增加该文件链接，请 PM 定（改 index 需走重建流程，本单未改）。

## 八、红线执行与环境实测

- 内存：18:56:33 实测 `FreePhysicalMemory = 3.93 GiB`，低于 4 GB 线；收尾 19:19 复测 `3.08 GiB`。本单全程只跑 python/node 读文件与脚本，未起容器栈、未重启服务、未构建镜像、未压测、未开微信开发者工具；未重跑 `scripts/build-diagram-atlas.mjs`。
- 未修改：业务代码、PRD/specs/tasks、`openspec/changes/*/tasks.md`、`成果/07-成果展示.html`、`docs/diagrams/` 下的图、`成果/08-设计图集/` 产物；未 commit。
- 本单新增/修改的文件仅：`docs/qa/d5-design-atlas-20261224/SELF-CHECK.md`、`docs/qa/d5-design-atlas-20261224/VERIFY.md`；`.tmp/d5*` 临时脚本与中间数据已清理（残留 0）。
- 环境说明：此前有人提到 Python 3.14.6；本单实测为 Python 3.12.10，以实测为准。
- 附注：`.tmp/` 是本仓库唯一临时目录；`docs/qa/d5-design-atlas-20261224/READABILITY.md` 不是本单产物，本单未改未删。

## 九、产品经理决定与落实（2026-12-24 19:45，逐条对应第七节未决事项）

| # | 未决事项 | 决定 | 依据与落实 |
|---|---|---|---|
| 1 | AC-5.1「http(s)://」口径 | **判满足，不改图** | AC-5.1 原文限定的是「外部 CDN 或 `http(s)://` **外链资源**」。`components.html` 那 5 处（`:288`、`:293`、`:368`）都在 `<code>` 内，是 `http://127.0.0.1:8081/api/v1`、`http://127.0.0.1:5173`、`http://localhost:5173`、`http://127.0.0.1:8088` 这类本机地址文本，不含 `href`/`src`，不加载任何东西。改掉反而丢失配置事实。**处置**：在生成器 footer 增一条「零外部资源口径」，如实披露 5 处字面计数与 `xmlns` 不计外链的说明。 |
| 2 | PNG 0 张 / index 2 分区 | **不补 PNG，不重构 8 分区** | AC-5.1 原文是「SVG 优先，PNG **作兼容**」——SVG 为必产、PNG 为可选兼容；11 张图 11/11 均有 SVG。分组方面 index 已有「8 类覆盖表 + 每张卡片 `<span class="tag t-info">类型</span>` 标签 + 两分区」三层信息，已满足「按图类型分组列出全部图」；改成 8 分区要重写卡片结构与 `id` 布局，会破坏 07 的 9 个契约锚点和本次已核状态，收益不抵风险。**处置**：footer 增一条「导出格式」说明 SVG 优先、PNG 未生成。 |
| 3 | 07 待填与过期文案 | **已由产品经理亲手填** | `07:181-189` 九行「图册证据」填为「已收 SVG+HTML · 自检 exit 0 / 0 finding」；`07:227` 改为「已产出：11 张图各含 HTML + SVG，2026-12-24 实测」并链 `SELF-CHECK.md`；`07:164` 的 notice 与 `07:308` 的状态说明同步改写；`07:211` H5 图册时间标签改为「P1 12-24 21:30 前回执」（与 W216 实际窗口一致）。实测：07 由 19,436 B → **20,060 B**，`待填` 计数 20 → **13**（余 A 轮 4 个 KPI、3 个产物状态、补证 X/Y、2 项存疑标注及说明文字），9 个契约锚点一个未动。 |
| 4 | index 自检入口 `:201` | **改，但改生成器不手改 index** | `成果/08-设计图集/index.html` 由 `scripts/build-diagram-atlas.mjs` 生成，手改会被下次重建覆盖。已改脚本 `:410` 起的 footer 模板，重跑 `node scripts/build-diagram-atlas.mjs`：`图集清单 11 项：已完成 11`、`UML 8 类覆盖 8/8`、`核心链路时序图 4/4`、`复制 22 个文件`，index 由 12,526 B → **13,530 B**；9 个契约锚点（`#seq-login` `#use-case` `#components` `#seq-order-pay` `#state-order` `#er-cred` `#deploy` `#seq-assist` `#seq-merchant-audit`）复核 **9/9 存在**；新 footer 三条 `grep` 命中 3。 |
| 5 | AC-5.3 语义复核未取得 | **已由 W218 + W219 补齐** | W218 核结构类 5 张图 208 条 data-source（错误 0、表述不准 10 处）；W219 核行为类 6 张图 191 项核对对象 / 305 条 data-source（错误 0、表述不准 7 处）。逐条并入 `CORRECTIONS.md` 第二、二·补节。**12 张图累计：错误 0、表述不准 17 处**；无一处画了不存在的服务/表/接口/字段/状态迁移。 |

**落实后校验（本节改动完成后实跑）**

```text
$ node scripts/check-doc-consistency.mjs
无差异。
PASS 19 / FAIL 0 / SKIP 3
DOC_EXIT=0

$ openspec validate --all --strict
Totals: 34 passed, 0 failed (34 items)
OPENSPEC_EXIT=0
```

本节改动的文件：`成果/07-成果展示.html`、`scripts/build-diagram-atlas.mjs`、`成果/08-设计图集/index.html`（由脚本重建）、`docs/qa/d5-design-atlas-20261224/CORRECTIONS.md`、本文件。未改任何图源、未改业务代码 / PRD / specs / tasks，未勾 tasks，未 commit。
