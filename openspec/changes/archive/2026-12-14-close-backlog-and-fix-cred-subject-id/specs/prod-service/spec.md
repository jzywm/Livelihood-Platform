# Spec Delta

## MODIFIED Requirements

### Requirement: 出向依赖

CRED / AICORE 两类出向依赖 MUST 经内部接口直连并携带 `X-Internal-Token`：CRED 只读取数，AICORE 只做异步审核任务提交与结果轮询；两者 MUST NOT 被写入、MUST NOT 落权威数据副本；读超时 MUST 取 `PROD_CRED_READ_TIMEOUT_MS` / `PROD_AICORE_READ_TIMEOUT_MS` = `2000` / `3000`；TRACE 已随 C-09 废弃，本服务不接该依赖；`PROD_DEP_STUB` 缺省 `false`、仅字面量 `true` 启用且与 `@Profile("stub")` 互斥，生产构建物 MUST 检索不到 stub 标识。向 CRED 索取信用分前 MUST 先解析出 CRED 认可的主体号；解析不出时 MUST 按「无信用分」降级，MUST NOT 把本域供应商号原样送去、也 MUST NOT 因此让读接口整体失败。

#### Scenario: 信用主体号在单一解析点确定

- **WHEN** 任一读接口需要展示某个供应商的信用分
- **THEN** 该供应商号 MUST 经同一个解析点换算为 CRED 认可的主体号，六个调用面（商品详情、选品广场、供应商档案、决策辅助、秒杀列表、秒杀详情）MUST NOT 各自实现换算；解析结果 MUST 为三种之一 —— `已解析`（送出主体号）、`未解析`（本域无权威映射）、`无档案`（CRED 明确无该主体记录）；`已解析` 之外的两态 MUST 按「无信用分」呈现，且 MUST 打一条含供应商号的 WARN

#### Scenario: CRED 只读与信用缺失降级

- **WHEN** 取信用分、信用构成与红黑榜
- **THEN** 使用源字段 `score` / `dims`，PROD 侧映射为 `creditScore` / `creditDims`；`redblackStatus` **由信用分阈值派生**（`creditScore ≥ 85` → `RED`、`< 60` → `BLACK`、其余或无信用分 → `NONE`）——`GET /cred/redblack` 契约只有分页榜单（`page`/`pageSize`/`type`/`listType`/`category`，**没有按主体查询的参数**），无法按 `subjectId` 取单条，故不在 PROD 侧调用它，阈值与 CRED 公示口径（红榜 ≥85 / 黑榜 <60）一致；CRED `404` + `3006`（该主体无信用分）时标签置「无信用分」、`creditScore` 取保守值 `0`、`trusted` 为 `false`，MUST NOT 伪造分数、MUST NOT 阻断列表或整页；CRED 超时 / 熔断返回 `504` + `5002` 整体失败（`creditScore` 为契约必填、无 `null` 位置，不降级），MUST NOT 静默置 `0` 冒充「无信用分」

#### Scenario: 依赖返回不可用的请求形态

- **WHEN** 读 CRED 返回 `400` + `1002`（主体号形态非法）或其他非 `404` / 非超时的错误
- **THEN** MUST NOT 折成 `504` + `5002`，MUST 按 `未解析` 降级（`creditScore` 取 `0`、`trusted` 为 `false`）并记 WARN 暴露该供应商号——`504` 语义保留给真正的超时与熔断，MUST NOT 把上游拒绝伪装成依赖不可用

#### Scenario: 解析口径未被证明时的边界

- **WHEN** 「本域供应商号 → CRED 主体号」的换算规则尚未由 CRED 侧书面确认
- **THEN** 该映射 MUST 按 `未解析` 处理（fail-closed），MUST NOT 用「账户号加前缀」「供应商号尾部数字截取」一类推断拼接冒充权威映射；待 CRED 定档后放开，并须有单测锁定换算值

#### Scenario: AICORE 图片审核与只标记不决策

- **WHEN** 提交 `POST /aicore/vision/reviews` 或 `POST /aicore/ocr`
- **THEN** 视觉审核受理码为 `200` 并返回 `taskId`，结果经 `GET /aicore/tasks/{taskId}` 轮询 `VisionReviewResult`（该 schema 无 `status` 字段）；AI 只输出疑似标记与置信度，MUST NOT 直接改写商品终态（R-05/C8）；通道失败返回 HTTP `502` + `4003` 并转人工复核，超时 `504` + `5002`

#### Scenario: 依赖桩边界与契约一致

- **WHEN** `PROD_DEP_STUB` 未设置、空串或 `false`，或设为字面量 `true`
- **THEN** 前者走真实依赖、后者启用 `@Profile("stub")` 桩；桩与生产 profile 互斥，生产构建物与配置中 stub 标识命中数为 `0`；桩返回 MUST 与 `openapi.yaml` 的字段名、嵌套与必填性一致
