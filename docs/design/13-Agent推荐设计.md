> 本文件是"向用户推荐哪一个商品"这条链路的 Agent 侧设计：画像、商品画像、匹配、上下文、ReAct、工具、评估。适用对象：要写 ASSIST 推荐链路的人、要在面试里讲清楚"推荐为什么这么排"的人。

# 0. 现状基线（代码为准，先摆事实）

```
+-------------------------------------------------------------+
| 排序      ranking.py  40/30/20/10 + 画像系数叠加  —— 真实现     |
| 理由      reasons 模板（含画像依据）              —— 真实现      |
| 会话      MAX_TURNS=20 / TTL 1800s / 只存脱敏用户文本 —— 真实现 |
| 意图      FAQ 规则优先 → LLM 六类 → FALLBACK      —— 真实现      |
| 候选      CatalogPort ← mock_catalog（开关切换）  —— 替身        |
| 画像      ProfilePort ← MockProfile / HttpProfile —— 缺省替身，可切真 |
| 购买验证   无 trade 端口                          —— 不存在      |
| ReAct     无循环，是"一轮意图 → 直接动作"          —— 不存在      |
+-------------------------------------------------------------+
```

三条决定设计走向的事实：

- **F1**：候选仍是替身（`mock_catalog`），**画像已具备真实适配器**（`HttpProfile`，配置 `ASSIST_PROFILE_BASE_URL` 后启用；地址为空时退回 `MockProfile`），中间的排序/理由/降级是**真的**。所以本设计的重点不是重写推荐，而是**给候选接真数据源**，并补 ReAct 与购买验证（`TradePort`，D29，本期未实现）。
- **F2**：ASSIST 被明确禁止持有长期记忆（`aicore/docs/README.md` §4.2「记忆边界」、边界基准 C16：习惯/影响因素由 PROFILE 唯一权威存储），**而 PROFILE 曾在本轮裁剪中被删**（后由 D27 复活、D33 升级为完整版，见 §1.1）；`profile` 端口仍指向 `http_profile`（`api/deps.py` 的 `_build_profile_port`：**代码缺省路径已对齐契约 `/profile/internal/profile`**（2026-11-24 修正），部署仍建议显式设置 `ASSIST_PROFILE_PATH` 便于审计，地址 `ASSIST_PROFILE_BASE_URL` 为空时走 `MockProfile`，见 §8 C4）。→ **画像的宿主是 PROFILE**；裁剪期一度无宿主，本版补回。
- **F3**：`eligible` 要求 `trace_complete == True`，但 TRACE 域已裁、无数据源。接真商品源后**候选会恒为 0**（`insufficient=true`），推荐"永远推不出来"。必须显式解掉。

# 1. 用户画像

## 问题

要回答：采什么、怎么表示、没数据怎么办、旧数据怎么衰减。而画像的宿主 PROFILE 曾随裁剪被删（F2），ASSIST 又不能存（边界红线）。

## 方案

### 1.1 宿主：复活 PROFILE（第 9 个服务，D27 复活、D33 升级为完整版）

| 选项 | 做法 | 成本 | 结论 |
|---|---|---|---|
| **P1 只做内部端点** | 只实现契约目标路径 `/profile/internal/profile`（ASSIST 代码缺省已对齐 `/profile/internal/profile`，2026-11-24 修正；部署仍建议显式设置 `ASSIST_PROFILE_PATH` 便于审计；表结构见 D33） | 2 天 | **采用**（D33 已把交付面扩为完整版） |
| P2 读时计算、不落库 | ASSIST 从 TRADE/PROD 实时派生 | 1.5 天 | 违反"不建记忆表"边界，且衰减/更新无落脚点 |
| P3 挂到 CRED | 复用档案域 | 1 天 | 行为数据进档案域，越界 |

**决定性理由**：`provider/http_profile.py` 已把调用形状写死——`ASSIST_PROFILE_PATH` 的**代码缺省已对齐契约路径 `/profile/internal/profile`**（`api/deps.py` 的 `PROFILE_INTERNAL_PATH`，2026-11-24 修正，此前是 `/internal/profile`），所以联调不必再靠环境变量纠偏，**部署仍建议显式设置 `ASSIST_PROFILE_PATH=/profile/internal/profile` 便于审计**（`ASSIST_PROFILE_BASE_URL` 为空时走 `MockProfile`），**不能宣称「ASSIST 零改动」**。字段侧代码同时认 camelCase 与 snake_case（`minorFlag`/`minor`、`factorCode`/`factor_code`），但**入参只发 `account_id`**（`http_profile.py` 的查询参数与 POST 体），契约规范字段是 `accountId`，故 PROFILE 侧按「`accountId` 与 `account_id` 都接受」实现。只要 PROFILE 实现这一个端点、返回 `minor` + `weights[]`，接真画像就只需按上述口径改环境变量（ASSIST 代码不动），`account_id` 的兼容由 PROFILE 侧承担。

> **现状（D33 + `implement-profile-habits` + `add-profile-management-page`）**：PROFILE 按完整版交付——3 张主数据表 `profile` / `profile_auth` / `profile_audit` + 习惯四表 `behavior_event` / `behavior_daily_agg` / `profile_habit` / `profile_habit_factor`、**11 个前端 operation**（`/profile/me` GET·PUT·DELETE、`/profile/me/opt-out`、`/profile/auth`、`/profile/audit`、`/profile/feeds`、`/profile/guidance`、`/profile/me/habits` GET·DELETE、`/profile/merchants/{merchantId}`），内部读仍是 `GET` + `POST /profile/internal/profile` 同路径。**G-08 消费端页面（D31 的有意例外）已随 `add-profile-management-page` 落地**：页面 `/me/profile` 可用，网关开放 `/api/v1/profile/**`、`internal-paths` 收窄为 `/api/v1/profile/internal/`（内部路径仍 `404 + 3006`）。采集 / 衰减链路已接通（日批重算 + `POST /aicore/habit/summarize`，见 §1.3），**仍缺真实事件生产方**（PROD / TRADE 未接 `POST /profile/internal/events`，见 P-29）。

### 1.2 表示：直接用既有 `ProfileWeight`，不新造

```
ProfileWeight(factor_code, weight=1.0,
              source ∈ {PROFILE_TAG, HABIT, HABIT_FACTOR},
              confidence, sample_size, evidence)
```

后三个字段就是为"冷启动 / 稀疏 / 可解释"设计的：`confidence` 与 `sample_size` 做收缩，`evidence` 进理由（"因为你常买食材"）。

### 1.3 采集：显式 + 隐式，只落日聚合

| 来源 | 事件 | 落点 |
|---|---|---|
| 显式 | 下单（TRD-1）、评价（TRD-6）、浏览/收藏（待补充） | PROFILE `behavior_daily_agg`（**P2**：日聚合、脱敏、不含对话原文） |
| 隐式 | 会话槽位（品类/预算/关键词，见 §4） | ASSIST session（Redis 30 分钟），**不进画像** |
| 派生 | 日聚合 → 习惯/影响因素 | 调 `POST /aicore/habit/summarize`（**现成端点、只算不存**），结果写 `profile.tags`（加密） |

这条链路本来是设计好的，被裁剪断掉了：`/aicore/habit/summarize` 明确写着"向 PROFILE 提供无状态计算"，在裁剪期因为没有 PROFILE 而成为死端点。PROFILE 已由 D27 复活、D33 升级为完整版，`implement-profile-habits` 又把**习惯计算接入**补齐——PROFILE 触发日批重算并调 `POST /aicore/habit/summarize`（AICORE 只算不存，结论落 `profile_habit` / `profile_habit_factor`，变量口径见 E-38 / E-41 / E-42，契约见 C-17），该端点已点亮；**唯一缺口是行为事件的真实生产方**（PROD / TRADE 尚未接 `POST /profile/internal/events`，见 P-29），当前只有内部入口与演示种子。

### 1.4 冷启动与稀疏：收缩，不猜

```
effective_weight = 1 + (raw_weight - 1) * shrink
shrink           = sample_size / (sample_size + m)      # m = 20，与评价的贝叶斯平滑同一个 m
```

- **冷启动（无事件）**：`weights = []` → 排序退化为纯规则 40/30/20/10。这不是降级，是**既有设计**（`ranking.py`：系数 1.0 = 中性；全 1 时排序与纯规则完全一致，可作断言）。
- **稀疏（1~3 次行为）**：`shrink` 自动把系数拉回 1.0，避免"买过一次米就只推米"。
- **`confidence` 缺失**：视为 1.0（中性），不放大也不惩罚。

### 1.5 更新与衰减：离线算，查询不碰时间

```
每日 02:00 任务：
  agg   = 读 behavior_daily_agg（近 90 天）
  decay = 0.5 ** (days_ago / 30)                 # 半衰期 30 天
  habit = POST /aicore/habit/summarize(agg * decay)
  upsert profile.tags（按 account_id 覆盖，不追加）
```

## 理由

复用 `ProfileWeight` + `/profile/internal/profile` + `/aicore/habit/summarize` 三个**已存在的契约**，新增代码量最小；冷启动诚实退化为规则排序（与 `insufficient` 的"不硬凑"口径一致）；衰减在离线算，查询链路才守得住 P95。

## 开放问题

- （待补充：`behavior_daily_agg` 的事件从哪来？下单/评价可查 TRADE，**浏览埋点没有定义**）
- （待确认（P2）：行为事件是"只读聚合"还是"也写事件"？本期 PROFILE 不自采，建议 P2 定为由 PROD/TRADE 驱动写入）
- （待确认：服务数 8 → 9，需同步 `01`/`02`/`03`/`06`/`07`/`10`/`90`）

# 2. 商品画像

## 问题

商品侧要"可被排序的特征"，且必须与用户画像**在同一空间可比**。而 PROD 目前只有 `item` 主数据 + 3 个沿用接口，SKU/库存/评价聚合是本期新增项（D19/D23）。

## 方案

### 2.1 商品特征：四个维度的来源

| 维度 | 来源 | 契约/字段 |
|---|---|---|
| 信用 | CRED `credit_score`（唯一权威） | 既有 |
| 价格 | PROD `item.price` / SKU 价 | PRD-1 / PRD-2 |
| 好评 | PROD 物化 `review_score` + `review_count`（D23：TRADE 写、PROD 聚合） | PRD-5 |
| 溯源 | **冲突：`trace_complete` 无源** | 见 2.2 |
| 在售 | `on_sale` | 既有 |

### 2.2 解掉 F3：溯源降级为"计分项"，不当门槛（D28）

| 选项 | 做法 | 后果 |
|---|---|---|
| A 保持 `eligible` 要求 trace | PROD 提供 `trace_complete` 替代布尔 | 语义被改写，且"资质齐全"≠"溯源链完整" |
| **B trace 从门槛降为 30 分权重的一项** | `eligible = on_sale AND credit ≥ 阈值` | 新品能进候选；"放心"标准放宽 |
| C 移除 trace 维度，权重让给 review | 40/0/20/40 | 与 R-09 的溯源叙事冲突 |

**采用 B + A 轻量版**：`eligible` 去掉 trace 硬条件；同时 PROD 提供 `qualification_ok` **映射**到 `trace_complete` 用于理由展示（"资质齐全"）。

> 原则：**门槛只该筛"能不能买"，不该筛"能不能被看见"**。否则新商品永远没曝光 → 评价永远起不来 → 死循环。

### 2.3 与用户画像对齐：靠既有的 `FACTOR_TO_DIMENSION`

```
用户侧 factor_code ──(FACTOR_TO_DIMENSION)──> 维度 {credit, trace, price, review}
商品侧 特征        ──(归一化)──────────────> 同一维度
```

`ranking.py` 已定义映射：`REVIEW/BRAND→review`、`PRICE/DISCOUNT/SPEC/PRICE_BAND→price`、`TRACE/FRESHNESS/QUALIFICATION/TIMELINESS→trace`、`CREDIT/SUPPLIER_TRUST→credit`；`OCCUPATION/CATEGORY_PREFERENCE/AGE_FIT/TIME_SLOT/FREQUENCY/CHANNEL→None`（**只进理由、不计分**，M1 口径）。

**"对齐"的全部答案就是维度命名这一层**，不需要向量空间、不需要学习排序。要做的只是保证 PROD 的字段能填进这四个维度。

## 理由

商品侧需要的不是"画像"，而是**四个可归一化的数值**，归一化规则已写好（credit=分数/100；price=(max-price)/(max-min)，同价记 1.0）。门槛降级是让冷商品有曝光的唯一解。

## 开放问题

- （待补充：`qualification_ok` 由谁判定？PROD 自判，还是复用 `POST /aicore/ocr` 的证照结果？建议复用，避免第二套资质判定）
- （待确认：评价聚合的刷新时效——D23 定为最终一致，若要求推荐立即可见则需同步刷新，成本上升）

# 3. 匹配与"符合用户心理预期"

## 问题

"符合心理预期"是感受不是指标。要能实现、能验收，必须拆成**可计算的约束** + **可读的理由**。

## 方案

### 3.1 定义：预期 = 硬约束 + 软偏好 + 可解释

```
expected(candidate) = hard_gates AND (soft_pref != strongly_negative)
  hard_gates = 预算内 ∧ 品类匹配 ∧ 在售 ∧ 信用达标
  soft_pref  = 画像维度系数命中（>1 加分、<1 降权，但不清零）
```

**软偏好只能降权，不能一票否决。** 画像来自历史行为，用户这次可能就想换口味；一票否决会让推荐池越来越窄，最后只剩他买过的（信息茧房）。这与 `ranking.py`"系数叠加不替换"一致。

### 3.2 可验收的"预期满足度"（仅用于离线评估）

```
expectation_hit(candidate) =
    1.0 * (预算命中 ? 1 : 0)
  + 0.5 * (品类命中 ? 1 : 0)
  + 0.3 * (画像维度命中数 / 4)
  + 0.2 * min(len(reasons), 3) / 3
```

区间 0~2.0，用于比较"改权重前后"谁更符合预期。**不用于线上排序**——线上仍用 40/30/20/10，避免双目标打架。

### 3.3 召回与排序：沿用两段式，不引入向量召回

```
召回  CatalogPort.candidates(category, keyword, budget_min, budget_max, trusted_only)
        └─ 接 PROD：GET /prod/items（PRD-1）+ 服务端过滤
排序  rank()：规则 40/30/20/10 → 画像系数叠加 → 理由生成 → insufficient 判定
```

**为什么不加向量召回**：当前品类粒度粗（农资/医美级的粗分类），演示环境商品量级小，embedding + 索引的收益为零。要写清**升级触发条件**：单品类商品 > 5000 且关键词命中率 < 30% 时再考虑。

### 3.4 可解释性：三层，全部由既有结构承载

| 层次 | 内容 | 载体 |
|---|---|---|
| 单条理由 | "信用分 92（≥80）""好评率 0.93""价格同品类偏低" | `reasons`（既有模板） |
| 为什么是这几个 | ≤5 个带理由的横向对比 | AS-5 `POST /assist/guide` |
| 为什么没有更多 | `insufficient=true` + `notice` | `RecommendOutcome.notice`（既有） |

**理由只能来自真实字段，不能由 LLM 自由生成**——LLM 只把结构化理由串成一句话，不产生事实。

## 理由

硬约束 + 软降权是唯一同时避免"推不准"和"越推越窄"的组合；预期指标放离线，避免线上双目标；可解释复用既有三段结构。

## 开放问题

- （待补充：点击/加购埋点未定义，`expectation_hit` 只能离线人工评估）
- （待确认：`trusted_only` 在 TRACE 裁剪后如何落地？建议 = 信用 ≥ 90 且资质齐全）

# 4. 上下文处理

## 问题

`MAX_TURNS=20` 全文塞进去会撑爆 token；"上次说预算、这次说换品类"需要**槽位延续与切换**，纯文本历史做不到。

## 方案

### 4.1 三段式上下文（在既有 session 上加一层，不改存储语义）

```
LLM 输入 =
  [系统提示 + 工具说明]
+ [槽位快照]      ← 结构化，会话内有效
+ [滚动摘要]      ← 1 条 ≤200 字，覆盖更早轮次
+ [近 4 轮原文]   ← turns[-4:]
+ [本轮用户输入]
```

| 段 | 来源 | 生命周期 | 新增? |
|---|---|---|---|
| 槽位快照 | session 新增字段 `slots{category,budget_min,budget_max,keyword,last_item_id}` | 会话内（TTL 1800s） | 新增（小改 `Session`） |
| 滚动摘要 | 超过 4 轮时把更早轮次压成一句话（**规则模板，不用 LLM**） | 会话内 | 新增 |
| 近 4 轮原文 | 既有 `turns` | 既有 | 复用 |

**摘要为什么不用 LLM**：每轮都要算，用 LLM 等于每轮多一次调用；推荐场景的摘要素材高度结构化（品类/预算/上次看了什么），模板足够，且可复现、可测试。

### 4.2 意图延续与切换

```
on_user_turn(text, intent):
  if intent == 指代类（"这个怎么样""就它了"）:
      用 last_action / slots.last_item_id 解析 → 不重新召回
  elif 槽位有新值 and 与旧值冲突 and 非指代:
      清空冲突槽位（category 变 → 清 keyword + budget）
  else:
      沿用旧槽位（"再便宜点" → 只改 budget_max）
```

### 4.3 与边界的对齐

| 数据 | 存哪 | 是否算"长期记忆" |
|---|---|---|
| 会话原文 turns | Redis `sess:{id}`，30 分钟 | 否 |
| 滚动摘要 | 同上，随会话销毁 | 否 |
| 槽位 | 同上 | 否 |
| 画像权重 | PROFILE `profile.tags`（AES-256-GCM 加密） | **是**（唯一长期记忆） |

一句话：**ASSIST 只持有"会话上下文"，长期记忆只有 PROFILE 一处。**

## 理由

槽位把"多轮指代"从"LLM 猜"变成"查表"，准确率与成本双赢；摘要用模板避免每轮一次 LLM；不新增存储介质，`/assist/session` 的清空语义不变。

## 开放问题

- （待确认：`MAX_TURNS=20` 是否下调到 12？取决于模型上下文窗口）
- （待补充：槽位是否要暴露到 `/assist/chat` 响应？建议不暴露，但要有埋点可观测）

# 5. ReAct

## 问题

现状是"一轮意图 → 直接动作"，没有推理循环。而"帮我挑一个"需要先澄清、再检索、必要时比对——但要防止把简单问题复杂化。

## 方案（D30）

### 5.1 形态：受限 ReAct（最多 3 步，每步一个动作）

```
Thought: 用户说"找个便宜点的米"，没给预算，且上次看的是食材
Action:  search_catalog(category=食材, keyword=米)
Observation: 12 个候选，价格 8~60 元
Thought: 跨度太大，直接排序会偏向高价 → 需要预算
Action:  clarify(questions=[预算区间, 是否只看放心店])
Observation: 用户答"20 以内"
Thought: 约束齐了
Action:  final_answer        ← 终止
```

**只允许两种动作**：调工具，或产出最终答案。**不允许一次返回多个工具调用**——多工具并行由编排层决定，不让模型自由发挥（可预测、可测）。

### 5.2 思考粒度：一步一个问题

- 每步 Thought ≤ 2 句；
- **不在 Thought 里做数值计算**（"平均 23.4 所以…"），数值一律取自 Observation，防算错；
- 允许的 Thought 只有三类：判断约束是否齐全 / 判断该调哪个工具 / 判断是否终止。

### 5.3 终止条件（先到先停）

| 条件 | 动作 |
|---|---|
| 拿到 ≥1 个满足硬约束的候选 | 进入排序 → final_answer |
| 槽位缺失且无法推断 | clarify（不计入步数） |
| 步数 = 3 | 强制 final_answer，如实说明信息不足 |
| LLM 预算/超时耗尽 | 降级纯规则 recommend |

### 5.4 失败回退（三级下沉）

```
LLM 不可用     → FALLBACK：FAQ 命中则答 FAQ，否则规则 recommend（既有 intent 的 FALLBACK）
工具超时/报错  → 跳过该工具，用已有 Observation 继续（不整链失败）
候选为空       → insufficient=true + notice（不硬凑，既有口径）
```

与 `http_profile.py` 既有原则一致：「取不到就是没有画像，**绝不能让整次推荐失败**」。

## 理由

推荐是**强规则**场景，多数请求"意图明确 + 槽位齐全"，直调即可；ReAct 的收益只在模糊意图；3 步上限 + 单一动作使延迟与成本可预估；不让模型算数是防幻觉最便宜的手段。

## 开放问题

- （待确认：ReAct 入口——全量请求都过，还是只有 `intent ∈ {GUIDE, 模糊}` 才进？**建议后者**，否则简单请求多花一次 LLM）
- （待补充：Thought 是否落库/可回放？建议只在日志留结构化摘要（步数、工具序列、终止原因），不留自然语言）

# 6. 工具调用设计

## 问题

工具清单必须来自**真实契约**，不能自造；还要定义何时调、串行还是并行、超时怎么办。

## 方案

### 6.1 工具清单（名字即契约名）

| 工具 | 映射契约 | 参数 | 返回 | 何时调 |
|---|---|---|---|---|
| `search_catalog` | `GET /prod/items`（PRD-1） | `category`/`keyword`/`budgetMin`/`budgetMax`/`trustedOnly`/`page` | 商品列表（分页） | 候选为空、或需要换条件 |
| `get_item` | `GET /prod/items/{itemId}`（PRD-2） | `itemId` | 详情 | 用户指代某商品、需补理由 |
| `get_reviews` | `GET /prod/items/{itemId}/reviews`（PRD-5） | `itemId` | 评价列表 + 聚合 | 用户问"口碑怎么样" |
| `list_orders` | `GET /trade/orders`（TRD-2） | `status`/`page` | 订单列表 | 购买验证（见 6.2） |
| `clarify` | `POST /assist/guide`（AS-5） | `answers`/跳过 | 追问模板或对比 | 槽位缺失 |
| `navigate` | `POST /assist/navigate`（AS-3） | 意图 + 角色 | `route`/`need_confirm` | 用户说"带我去" |
| `quick_actions` | `GET /assist/quick-actions`（AS-7） | 角色 | 卡片列表 | 首页/空态 |

> **注意方向不能混**：评价写入在 TRADE（TRD-6）、读取聚合在 PROD（PRD-5）——这是 D23 的直接后果。**不由 LLM 触发评价写入**。

### 6.2 购买验证：新增 `TradePort`（唯一新增组件，D29）

- **为什么必须新增**：`port/` 下只有 `acc/catalog/cred/profile/ticket/trace_data`，**没有 trade**；而"已购不再推 / 复购提醒"必须查订单。
- **不做的事**：不让 ASSIST 直连 TRADE 的库（跨域），也不把订单复制进 ASSIST（违反边界）。
- **端口形状**：
  ```
  TradePort.purchased(account_id, item_id) -> bool
  TradePort.recent_orders(account_id, limit) -> list
  ```
  实现走 `GET /trade/orders`（TRD-2），内部 Token + traceId；**失败视为"未知"，不阻断推荐**。

### 6.3 串行与并行

```
并行（asyncio.gather，上限 2）：
    profile.weights(account_id)  ‖  search_catalog(...)
串行（按需）：
    get_item → get_reviews（先详情后口碑）
禁止：
    排序前串行拉 N 个商品详情（N 次 IO 会打穿 P95）
```

**排序只依赖列表字段**（credit/price/review_rate/qualification），详情只在补理由时拉——这是压住 P95 的关键。

### 6.4 超时与错误

| 层 | 超时 | 失败处理 |
|---|---|---|
| 网关 → ASSIST | 5s（`application.yml` 路由 metadata） | 504 + 5002 |
| ASSIST → 工具（PROD/TRADE/PROFILE） | 1s（网关内部服务口径） | 跳过该工具，降级 |
| ASSIST → LLM | 3s | FALLBACK |
| 重试 | **不重试**（只读操作，重试只放大延迟） | 直接降级 |

## 理由

工具表全部落在已确认契约上，实现时不必再做接口设计；排序只用列表字段，把"推荐接口"与"详情接口"解耦，直接决定 P95；"不重试 + 降级"符合既有 fallback 风格与 `insufficient` 的如实说明口径。

## 开放问题

- （待补充：`TradePort` 鉴权——内部 Token 还是走网关？建议内部 Token、不经网关，与 aicore 内部接口口径一致）
- （待确认：`search_catalog` 的 `trustedOnly` 在 PROD 侧如何实现，见 §3）
- （待补充：并发上限。目前只有 profile+catalog 两个；若将来加召回分桶，需设并发闸门）

# 7. Agent 优化

## 问题

要能回答"好不好、为什么慢、值不值"。现在只有 `intent_stats` 四个计数器，推荐侧没有指标。

## 方案

### 7.1 指标三层

| 层 | 指标 | 怎么算 |
|---|---|---|
| 效果（离线） | nDCG@5、MRR、`expectation_hit` 均值、`insufficient` 率、理由覆盖率 | 固定评估集（50 条 query→期望商品），改权重重跑 |
| 效果（在线） | 点击率、加购率、下单转化率 | **需要埋点（待补充）** |
| 工程 | P95 延迟、LLM 调用次数/请求、工具失败率、降级率 | 扩 `intent_stats` 同款进程内计数 + 指标聚合 JOB（`metrics_job`/`metrics_scheduler` 已存在） |

### 7.2 评估方式：A/B 用现成的热更新开关

`assist.recommend.weights` 本来就是**配置热更新**（`recommend.py` 的 `_weights()` 每次读配置）：账号哈希分桶 → 读不同权重集 → 对比 `expectation_hit` 与点击率。**权重改动不需要发版**，本身就是可讲的工程点。

### 7.3 可观测：一次请求要能回答三件事

```
1. 走了哪条路径？   （直调 / clarify / ReAct 几步）
2. 每步花了多久？   （profile / catalog / llm / 排序 分别计时）
3. 为什么是这个结果？（候选数、淘汰原因、画像系数、终止原因）
```

全部带 `traceId`（网关注入 `X-Request-Id` 透传）；**不记录**用户原文与画像明细（脱敏红线），只记录结构化摘要。

### 7.4 延迟与成本预算

| 项 | 预算 | 手段 |
|---|---|---|
| 单次推荐 P95 | ≤ 500ms（API 口径）/ AI 同步 ≤ 3s（aicore 同款） | 排序只用列表字段；不串行拉详情 |
| LLM 调用 | ≤ 2 次/请求 | 规则优先；ReAct 只对模糊意图启用 |
| 画像读取 | ≤ 1 次/请求，缓存 10 分钟 | Redis 短 TTL + 会话内复用 |
| 候选缓存 | 同条件 60 秒 | 键含 `category/keyword/budget/trustedOnly`（与前端查询键同口径） |

## 理由

离线指标是唯一能证明"改动变好"的东西；在线指标需要埋点，本版可以不做，但**必须承认是缺口**；权重热更新已把 A/B 基础设施做好；延迟关键不在 LLM，而在"别在排序前拉详情"。

## 开放问题

- （待补充：埋点方案——没有曝光/点击就无法做线上评估，这是本节最大的空洞）
- （待确认：评估集由谁标注？建议先 20 条，覆盖 3 个品类 × 明确/模糊两种意图）
- （待补充：LLM 成本归因——aicore 的"成本三层护栏"是登记待落地，ASSIST 侧没有；是否要做取决于是否真接 LLM）

# 8. 与既有决策/缺口的冲突清单

| # | 冲突 | 证据 | 处置 |
|---|---|---|---|
| C1 | 强监管品类枚举不一致：代码 `("农资", "医美")`，文档曾写"农资/食材" | `service/recommend.py` 的 `REGULATED_CATEGORIES` | **以代码为准**，已改 `03`/`11` 为"农资/医美" |
| C2 | `eligible` 要求 `trace_complete`，但 TRACE 已裁 | `service/ranking.py` + `03` | 按 §2.2 方案 B 降级 → **D28** |
| C3 | 画像权威存储原定 PROFILE（已裁），ASSIST 不得存记忆 | `aicore/docs/README.md` §4.2、C16 | 复活 PROFILE → **D27**（服务数 8→9）；交付面由 **D33** 升级为完整版 |
| C4 | `profile` 端口指向已裁服务；**代码缺省路径已对齐契约 `/profile/internal/profile`**（2026-11-24 修正，此前为 `/internal/profile`；见 `api/deps.py` 的 `PROFILE_INTERNAL_PATH`） | `api/deps.py` `_build_profile_port` | D27 已实现该端点（D33 扩为完整版）；**部署仍建议显式设置 `ASSIST_PROFILE_PATH=/profile/internal/profile`**（便于审计与回滚；显式注入优先于代码缺省）；`ASSIST_PROFILE_BASE_URL` 为空时走 `MockProfile`（不能算「已联调」）；**不是「零改动」** |
| C5 | 无 trade 端口，购买验证无法做 | `port/` 目录清单 | 新增 `TradePort`（§6.2）→ **D29** |
| C6 | 推荐依赖 PROD 的 `review_score`，而它依赖 D23 物化 | D23 | 时序上先有 PROD 评价聚合，再接推荐；否则 `review` 维度只能取全站均值 |

# 9. 待补充清单

1. （待补充：浏览/点击埋点方案——决定 `expectation_hit` 能否线上校验）
2. （待补充：`behavior_daily_agg` 的事件来源与写入方）
3. （待补充：`qualification_ok` 的判定方（PROD 自判 vs 复用 `/aicore/ocr`））
4. （待补充：`TradePort` 的鉴权与超时细节）
5. （待补充：评估集（20 条 query × 期望商品）的标注规范）
6. （待确认：`MAX_TURNS=20` 是否下调到 12）
7. （待确认：ReAct 入口判定（全量 vs 仅模糊意图））
8. （待确认：`trustedOnly` 在 TRACE 裁剪后的判据）
9. （已定（D33 + `implement-profile-habits`）：`PROFILE` 表结构为 3 张主数据表 `profile` / `profile_auth` / `profile_audit` + 习惯四表 `behavior_event` / `behavior_daily_agg` / `profile_habit` / `profile_habit_factor`，以 `services/profile/docs/er.md` 为准；仍待补充：行为事件的真实生产方（PROD / TRADE 接 `POST /profile/internal/events`，见 P-29））

# 10. 按依赖排序的下一步

```
第 1 步  PROD 侧先供出"四个数值"            ← 一切前提
         sku/price + review_score 物化 + qualification_ok 映射
第 2 步  解 C2：eligible 去掉 trace 硬门槛   ← 一行判定 + 一条测试
         测试："新商品无溯源仍可进候选"
第 3 步  PROFILE 完整版（D33，已完成）：/profile/internal/profile（GET+POST）+ 3 张主数据表 + 习惯四表 + 11 个前端 operation
         页面与网关路由已由 add-profile-management-page 开放（G-08 消费端页面例外）；已接上 ASSIST 现成端口（代码缺省已对齐 /profile/internal/profile，2026-11-24 修正；部署仍建议显式配 ASSIST_PROFILE_PATH 便于审计；地址空走 MockProfile；非零改动）；habit/summarize 已由 implement-profile-habits 接入
第 4 步  TradePort：GET /trade/orders
第 5 步  上下文层：槽位 + 滚动摘要（只改 ASSIST 内部，可与 1~4 并行）
第 6 步  受限 ReAct：3 步上限 + 工具白名单（依赖前 5 步工具可用）
第 7 步  指标与评估集（可与第 1 步并行开始）
```

**为什么第 2 步排在 PROFILE 之前**：它是一行判定 + 一条测试，却决定"系统会不会永远返回空"——**先解阻塞，再补能力**。