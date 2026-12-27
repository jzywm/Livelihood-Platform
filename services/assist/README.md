# 助手服务（ASSIST）· 候选目录、推荐响应与成本护栏说明（v1.3.0）

本文档记录 `add-personalized-recommendation` M1 后端批次一（tasks 1.1 / 1.2 / 2.1 / 2.2 / 3.2）与批次二（tasks 4.1 / 4.2 / 5.1 / 5.2 / 9.1 / 9.3）的落点与口径。
接口全集与字段的权威定义见 [`docs/openapi.yaml`](docs/openapi.yaml)（v1.3.0）；服务总体说明见 [`docs/README.md`](docs/README.md)。

## 1. M1 候选目录口径（演示数据）

- M1 只启用**演示目录**：`services/assist/src/assist/provider/mock_catalog.py` 的 `MockCatalog`（内置 14 条演示商品，`source = "mock"`）。
  - 14 条中通过达标过滤（在售 + 溯源完整 + 信用分 ≥80）的食材类共 10 条：原 3 条（五常大米 59.9 元、非转基因食用油 79 元、高筋面粉 45 元）加 tasks 3.3 新增 7 条演示食材；其中 50 元内 6 条（高筋面粉、恒温鲜鸡蛋、原味挂面、酿造生抽、干香菇、干黄豆）。演示池满足「≥10 条达标候选」，支撑 AC-09。
- 推荐响应中的 `demo=true` 仅由候选源决定（`getattr(catalog, "source", None) == "mock"`），供前端在候选卡片上标注「演示数据」，不靠前端硬编码、不随请求参数变化。
- 主装配 `services/assist/src/assist/api/deps.py` 通过 `build_catalog(config)` 单一出口选择候选源，读取既有开关族 `assist.switches` 下的 `catalog_provider` 字段（`PROVIDER_SWITCH_KEY = "assist.switches.catalog_provider"`）：
  - 缺省、`mock` 或未知取值 → `MockCatalog`（演示目录）；
  - `live` → 必须由调用方注入 `CatalogPort` 实现；主装配未注入时抛
    `NotImplementedError("live 候选源尚未接入：请注入 CatalogPort 实现后再切源（design G4，M2 PROD 落地）")`，
    启动即显式失败，**绝不拿演示数据冒充真实候选**；
  - 切换配置只需改 `assist.switches.catalog_provider`，不改代码、不改对外接口字段。
- 本批**未实现** `CatalogPort` 的真实（live/prod）适配器（tasks 3.1 不在本批范围，真实候选源接入在 M2 另做）。
- 关键约束：M1 不允许把演示数据当真实数据展示——所有演示候选响应必须带 `demo=true`。

## 2. 推荐响应字段（`POST /assist/recommend`，v1.2.0）

旧字段 `candidates` / `insufficient` / `notice` **不改名、不删除**；新增字段如下：

| 字段 | 类型 | 口径 |
| --- | --- | --- |
| `mode` | string，枚举 `PERSONALIZED` / `GENERAL` | `PERSONALIZED`=本次应用了画像权重；`GENERAL`=仅通用规则（无画像权重可叠加） |
| `degraded` | string \| null | 降级来源码；未降级为 `null`。五级来源码：`page_fallback`、`llm`、`profile_missing`、`personalization_off`、`insufficient`，按本次实际走过的降级路径取一个（见下） |
| `insufficient` | boolean（旧字段） | 候选不足，如实提示不硬凑；同时保留 `notice` 文案 |
| `demo` | boolean | 候选来自演示目录时为 `true`，前端须标注「演示数据」 |
| `personalized` | boolean | 本次是否实际应用画像权重，与 `mode == "PERSONALIZED"` 等价 |

说明：当画像权重为空且候选不足时，`degraded` 取画像侧来源码，`insufficient` 仍独立为 `true`。

### 2.1 五级降级（tasks 2.2）

降级判定**只看状态、不为标记额外调用 LLM**（首页列表模式 0 次 LLM）；每态都带可辨别标记：

| 降级态 | 触发条件 | 响应标记 | 候选与排序 |
| --- | --- | --- | --- |
| 整页回退 `page_fallback` | 候选源 `catalog.candidates` 抛异常（取数整体失败） | `mode=GENERAL`、`degraded=page_fallback`、`personalized=false`、`insufficient=true`、`notice` 为降级提示 | `candidates=[]`；不返回 500。M1 不接 PROD、无 PROD 全局快照来源，**不伪造候选**，仅返回结构化信号，由前端按 design D4 回落 PROD 全局快照/错误态 |
| 模型失败 `llm` | `assist.switches.llm_enabled=false`，或 LLM 自带熔断器处于 `open` | `mode=GENERAL`、`degraded=llm`、`personalized=false` | 不取/不用画像权重，仍按规则四因子返回候选；不阻断推荐列表 |
| 画像缺失 `profile_missing` | 画像端口未装配（`profile=None`） | `mode=GENERAL`、`degraded=profile_missing`、`personalized=false` | 纯规则排序 |
| 关闭个性化 `personalization_off` | 画像端口存在但返回空权重（关闭/未授权/样本不足） | `mode=GENERAL`、`degraded=personalization_off`、`personalized=false` | 纯规则排序，不出现画像依据 |
| 候选不足 `insufficient` | 达标候选为 0 | `mode=PERSONALIZED`（有画像权重时）或 `GENERAL`；无更早降级来源码时 `degraded=insufficient`；`insufficient=true` 且 `notice` 非空 | 有画像权重时仍标 `PERSONALIZED`，`degraded=insufficient`；已有更早来源码时保留该来源码，`insufficient` 独立为 `true` |

优先级：`page_fallback` > `llm` > `profile_missing` > `personalization_off`；`insufficient` 仅在没有更早降级来源码时填入 `degraded`。降级时写结构化日志 `assist.recommend.degraded`，只记 `mode`/`degraded`/`insufficient`/`demo` 等来源码，不记对话原文或画像字段。

### 2.2 账号级限流（PRD 33 R6 / AC-21）

- **推荐读路径单列一档**：`POST /assist/recommend` 使用独立账号桶，缺省 **60 次 / 60 秒**（令牌桶，不严于网关 recommend 档 60 次 / 60 秒）；`POST /assist/guide`、`POST /assist/chat` 等仍走通用 AI 档 **10 次 / 60 秒**，两类配额互不占用。
- **配置入口**：环境变量 `ASSIST_RECOMMEND_RATE_LIMIT_MAX`、`ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS`；配置中心下发 `assist.switches.recommend_rate_limit_max`、`assist.switches.recommend_rate_limit_window_seconds`（下发值覆盖环境变量兜底，热更新后下一请求生效）。
- **缺失/非法回落**：配置整体替换后缺键或值非法时，逐项回落 60/60 并写 WARNING 日志 `assist.ratelimit.recommend.fallback`（字段 `issues` 标明 `:missing` / `:invalid`），不会因缺配置启动失败。
- **Redis 键隔离**：推荐档用 `ratelimit:recommend:tb:{account_id}`，通用 AI 档仍为 `ratelimit:tb:{account_id}`；Redis 不可用时与通用档一致降级进程内固定窗口并记 WARNING，不静默放行。

## 3. 排序口径（tasks 1.1 / 1.2）

- 规则四因子不变：信用 40% + 溯源完整度 30% + 价格 20% + 好评率 10%；画像权重**叠加不替代**规则分，仍只影响排序、不影响定价。
- **统一画像码**：使用实际画像码 `CATEGORY_PREF`（不再使用误写的 `CATEGORY_PREFERENCE`；旧误写码按未识别码处理，只进理由不计分）。
- **品类匹配维度**：`CATEGORY_PREF` 映射到 `category` 维度。`evidence` 中带有可映射的偏好品类码（当前 M1 最小映射：`CAT_FOOD_GRAIN` →「食材」）时，命中该品类的候选系数为 `1 + 权重`（>1），未命中为 `1`；无可用证据或未知品类码只进理由、不参与计分。品类词典随后续真实画像数据扩充。
- **价格敏感度**：`PRICE_SENSITIVITY` 补齐映射到 `price` 维度，系数计算沿用既有「叠加不替代」口径。
- `OCCUPATION`、`AGE_FIT` 维持 `None`（只进理由、不改分）。
- **可复算**：同一候选集、同一权重与画像权重，无论输入顺序或重复调用，排序结果与分数一致（分数相同时按 `itemId` 升序）。
- **多样性上限**：同一品类连续占位 ≤3 张（`DIVERSITY_MAX_CONSECUTIVE = 3`）；贪心重排只让位、不丢候选。候选池只有单一品类时保持规则排序（上限尽力而为）。

## 4. 理由、对话推荐与 LLM 成本护栏（tasks 4.1 / 4.2 / 5.1 / 5.2 / 9.1 / 9.3）

### 4.1 结构化理由与 traceId

- 理由由后端按候选真实字段生成：品类 `category`、信用分 `creditScore`、溯源完整度 `traceComplete`、价格 `price`、好评率 `reviewRate`，以及画像依据 `profile`（仅启用画像时）。每条 `reasons[i]` 对应 `reasonTraceIds[i]`，值由 `reason_trace_id(itemId, field, value)` 取 SHA-256 前 16 位（`rt-` 前缀）生成，可由候选对象上的字段值原样复算。
- M1 演示目录没有距离、时效字段，**不编造数值**；仅按实际可取字段生成理由。接入真实目录后如需距离/时效，须在 `CatalogItem` 与 PROFILE 契约中先补齐字段（缺口见 §6）。
- 单测断言每条理由事实的字段值都能在候选对象上取到；集成测试抽样 200 条（service 层 `Recommender(limit=200)`，因为 `POST /assist/recommend` 当前固定最多返回 10 条）逐条复算 traceId。

### 4.2 模型串句

- 仅对话推荐在规则候选生成后调用一次模型串句；`synthesize` 只把候选的 `{name, reasons}` 交给模型，不传用户身份、画像明细或对话原文。
- 首页列表模式（`POST /assist/recommend`）**0 次 LLM 调用**。对话推荐每个请求最多 1 次；模型异常、`LlmUnavailable`、超时或返回空白文本时回退到 `structured_reasons`（与结构化理由拼接完全一致），并在内部结果标记 `degraded=llm`。
- 超时沿用 `LlmPort` 既有默认 3.0 秒（硬编码，M1 未新增配置项）。

### 5.1 多轮上下文与槽位映射

- 对话推荐只聚合当前会话最近 3 个用户轮次（`recent_user_texts`，含本轮）；品类只能落到真实词表（当前仅「食材」「酒类」及 README 约定同义词），预算只能落到固定区间 `0-50 / 50-100 / 100-300 / 300+`。
- 无法识别的购买对象（如「无人机」）记入 `unknown` 返回 `CLARIFY`，不猜品类；只有预算没有品类时追问品类；无购买意图不进入推荐。
- 时效方面识别到「今天送到」等时效诉求时仍按品类+预算推荐，并附提示「当前演示目录暂不支持时效筛选，已按品类与预算推荐。」（演示目录无时效字段）。

### 5.2 明确意图动作帧

- 直接意图在意图识别最前匹配，命中后直接下发 `NAVIGATE` 动作帧（`intentType=NAVIGATE`），**不调用主模型（`llm_calls=0`）**，且不覆盖 FAQ。
- 白名单既有约束：`orders`（`/manage/orders`）仅 `merchant` / `supplier` 可跳转；`consumer` 没有订单路由白名单条目，因此不伪造该路由，测试用 `complaint_progress`（consumer，`/complain/list`）与 merchant 角色的「打开我的订单」分别验证。

### 9.1 三问日志、调用指标与画像缓存

- 每次推荐输出 `assist.recommend.trace` 日志：`path`（list / chat / guide）、`timings`（`catalogMs` / `profileMs` / `rankMs` / `totalMs`）、`degraded`、`mode`、`llmCalls`、`candidates`、`demo`；不包含账号、对话原文、画像字段或密钥。
- `llm_calls_per_request` = `llm_calls_total / recommend_requests_total`（分母为 0 时按既有口径处理），在 `/metrics` 暴露为 `assist_llm_calls_per_request` gauge，源码在 `service/metrics_job.py` 与 `api/prometheus.py`。
- 画像权重按账号缓存 10 分钟（`DEFAULT_TTL_SECONDS=600.0`），一次推荐请求最多读取一次；空权重（关闭个性化）同样缓存，避免重复读 PROFILE。`Recommender.invalidate_profile(account_id)` 可显式失效缓存。
- AC-15：现有 PROFILE 内部读 `POST /profile/internal/profile` 回传 `personalized=false` 表示已删除或关闭个性化；`provider/http_profile.py` 现在读取到该标记时丢弃权重。**缺口**：该契约没有 `deletedAt`/版本号/删除事件，ASSIST 在 10 分钟缓存命中期间无法主动感知删除，仍可能用到删除前的缓存权重；要完全满足 AC-15 需 PROFILE 在删除时通知失效或返回可比较的删除标记/时间戳（不在本批改 PROFILE 契约）。

### 9.3 LLM 成本护栏轻量版（PRD 33 号 L156 与 AC-09）

- **PRD L156/AC-09 要求、tasks 已补列 9.3（现 25 项）**；AICORE 统一护栏另立项，不在本变更。
- 新增配置项 `assist.switches.llm_daily_call_limit`，**默认 1000 次/UTC 日**；非法/缺失/布尔值回退 1000，负数归 0。
- `service/llm_guard.py` 的 `LlmCostGuard`：按调用方归因计数（`chat`、`recommend.synthesize` 等），UTC 日分桶；`try_acquire` 在达到阈值时返回 False 并写 WARNING 日志 `assist.llm.quota_exceeded`；成功调用写 `assist.llm.call`；`daily_summary` 可按天汇总。日志只含调用方、角色、接口、计数、日期与阈值，不含密钥/用户输入/画像明细。
- 超限后：对话推荐主模型不再调用（`_recommend_from_chat` 先 `try_acquire`，失败走离线兜底）；串句不再调用（`synthesize` 返回结构化文案）；列表推荐仍按规则返回候选，响应 `degraded=llm` 且 `notice` 含「通用推荐（模型通道不可用或当日额度已用尽）」。
- 故障注入测试（LLM 超时/关闭/额度耗尽）在默认演示池（14 条、达标 10 条）下仍返回 ≥10 条候选并标「通用推荐」、`demo=true`；超时用例由连续 5 次串句失败打开熔断，列表模式不再调用 LLM。

## 5. 验证命令

在 `services/assist` 目录下（Python 3.12 虚拟环境）：

```bash
.venv/Scripts/python -m pytest -k ranking
.venv/Scripts/python -m pytest -k degrade
.venv/Scripts/python -m pytest
.venv/Scripts/python -m pytest tests/contract/test_openapi_contract.py
.venv/Scripts/python -m pytest tests/unit/test_reason_and_guard.py tests/unit/test_slots_and_cache.py tests/api/test_recommend_chat_batch2.py
```

- 排序：`tests/unit/test_ranking.py` 覆盖命中/未命中/权重为空、品类匹配、`PRICE_SENSITIVITY` 映射、`OCCUPATION`/`AGE_FIT` 维持 `None`、可复算与同品类连续占位 ≤3。
- 响应：`tests/unit/test_recommend.py` 与 `tests/api/test_assist_recommend.py` 覆盖 `mode` / `degraded` / `demo` / `personalized`、旧字段形态不变，以及 mock/live 快照对比（仅 `demo` 不同）。
- 降级：`tests/api/test_degrade.py` 为五级降级各提供一条 HTTP 集成测试，逐态断言 `mode` 与 `degraded`（含模型熔断/开关关闭与整页回退）。
- 契约：`tests/contract/test_openapi_contract.py` 断言 openapi v1.3.0 的 `RecommendResult` required 与字段类型、枚举，且既有操作不变。
- 批次二：`tests/unit/test_reason_and_guard.py`、`tests/unit/test_slots_and_cache.py`、`tests/api/test_recommend_chat_batch2.py` 覆盖 4.1 / 4.2 / 5.1 / 5.2 / 9.1 / 9.3 与 AC-09。
- 推荐限流：`tests/api/test_recommend_rate_limit.py` 覆盖 recommend 第 11 次不 429、10 次后 4 并发不 429、guide 第 11 次仍 429/2004、配置缺失回落 60/60 + WARN、阈值热更新；`tests/unit/test_config.py` 与 `tests/unit/test_ratelimit.py` 覆盖配置解析/回落与 Redis 键隔离。

## 6. 已知缺口与未做项

| 任务/AC | 缺口 | 现状与原因 |
| --- | --- | --- |
| 4.1 | 距离、时效字段 | M1 演示目录 `CatalogItem` 无距离/时效字段，未编造；仅按实际字段生成理由 |
| 5.2 | consumer「打开我的订单」 | 白名单 `orders` 仅 merchant/supplier；consumer 无订单路由，不伪造，测试改用白名单内意图验证 0 LLM |
| 9.1 / AC-15 | PROFILE 删除后缓存失效 | PROFILE 仅有 `personalized=false` 标记，无删除时间戳/事件；10 分钟缓存窗口内仍可能用旧权重，需 PROFILE 侧小单配合（未改契约） |
| 3.1 | 真实 CatalogPort 适配器 | M1 只装配演示目录；`live` 未注入时启动显式失败，留 M2 |

已补齐：tasks 3.3 将演示目录扩至 14 条（达标 10 条），AC-09 故障注入用例改为使用默认演示池，不再注入 12 条替身。
