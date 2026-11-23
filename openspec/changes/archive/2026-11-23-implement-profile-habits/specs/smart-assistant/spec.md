# Spec Delta

## ADDED Requirements

### Requirement: 行为事件采集与日聚合

画像服务 SHALL 接收服务端内部行为事件写入，事件 MUST 脱敏、MUST NOT 含对话原文。系统 MUST 按 账户 × 日 × 行为类型 × 品类 幂等聚合，重复聚合 MUST 覆盖原行而非追加；跨月聚合 MUST NOT 在在线请求链路做跨表 JOIN。

#### Scenario: 同一窗口重复聚合只有一行

- **WHEN** 同一账户同一天同一行为类型同一品类重复提交事件
- **THEN** 聚合结果只有一行，计数为累计值而不是新增行

#### Scenario: 对话原文不入库

- **WHEN** 事件载荷中携带对话原文
- **THEN** 系统在落库前脱敏，行为表与聚合表中均查不到原文

#### Scenario: 未授权账户的事件被拒

- **WHEN** 行为数据授权已撤回的账户收到事件写入
- **THEN** 系统拒绝写入并记录拒绝原因

### Requirement: 习惯与因素的无状态计算

习惯与购买影响因素的汇总计算 SHALL 由 AICORE 以无状态方式提供（`POST /aicore/habit/summarize`）。AICORE MUST NOT 持久化习惯数据、MUST NOT 建记忆表；画像服务负责触发与落库。计算 MUST 使用 90 天滚动窗口与时间衰减，样本量低于 20 时 MUST 降低置信度。

#### Scenario: AICORE 不落库

- **WHEN** 完成一次习惯汇总计算
- **THEN** AICORE 不新增任何用户长期记忆表或记录

#### Scenario: 样本不足返回低置信度

- **WHEN** 某账户的决策事件少于 20 条
- **THEN** 返回的结论置信度明显偏低，不给出高置信结论

#### Scenario: 计算失败保留上一版结论

- **WHEN** AICORE 调用超时或失败
- **THEN** 画像服务保留上一版习惯结论，不阻塞画像读写

### Requirement: 习惯与因素的唯一权威存储

习惯结论与购买影响因素权重 MUST 唯一存储在画像服务。每条记录 MUST 只含权重、样本量、置信度与可解释证据，MUST NOT 存人格推断标签；`sampleSource` MUST 如实标注 `BEHAVIOR`、`PURCHASE` 或 `MIXED`。

#### Scenario: 记录不含人格标签

- **WHEN** 读取任一习惯或因素记录
- **THEN** 只出现权重、计数与结构化证据，不出现「价格敏感型」一类推断标签

#### Scenario: 无交易期样本来源如实标注

- **WHEN** 平台尚无交易数据时生成习惯结论
- **THEN** `sampleSource` 为 `BEHAVIOR`，不得标为 `PURCHASE`

### Requirement: 习惯的四权与联动

用户 SHALL 能查看与清除自己的习惯与影响因素；查看与清除 MUST 各写一条审计。关闭个性化 MUST 停止重算并返回上次结论且 `personalized=false`；删除画像 MUST 联动标记删除并使用同一 30 天清理期限；未成年人 MUST 返回空列表。

#### Scenario: 查看习惯写审计

- **WHEN** 用户请求 `GET /profile/me/habits`
- **THEN** 返回习惯与因素列表，并新增一条 `VIEW` 审计

#### Scenario: 清除后列表为空

- **WHEN** 用户请求 `DELETE /profile/me/habits`
- **THEN** 再次查看返回空列表，并新增一条 `DELETE` 审计

#### Scenario: 删除画像联动习惯

- **WHEN** 用户删除画像
- **THEN** 该账户的习惯与因素记录被标记删除，清理期限与画像一致

#### Scenario: 未成年人返回空

- **WHEN** 已识别为未成年人的账户请求习惯列表
- **THEN** 返回空列表，且不因此报错

### Requirement: 因素码唯一口径

习惯与影响因素的因素码 MUST 以画像契约为唯一码表：`PRICE`、`CREDIT`、`TRACE`、`REVIEW`、`DELIVERY`、`BRAND`、`PROMO`、`SPEC`、`FRESHNESS`、`CERT`。消费方 MUST 按该码表映射，MUST NOT 另立同义码。

#### Scenario: 排序侧能识别全部十个码

- **WHEN** 画像返回十类因素权重
- **THEN** 推荐排序侧能把每一个码映射到信用、溯源、价格、好评四个维度之一或明确的「只进理由」类

#### Scenario: 未识别码只进理由不计分

- **WHEN** 画像返回一个不在码表内的因素码
- **THEN** 排序侧忽略其计分，只在理由中如实标注，不报错

### Requirement: 习惯权重只进排序不进定价

习惯与因素权重 MUST 只用于推荐排序叠加，MUST NOT 进入任何定价计算或价格展示。画像或习惯不可用时 MUST 回退规则排序，价格 MUST NOT 因此变化。

#### Scenario: 权重不参与价格计算

- **WHEN** 同一商品对两个习惯权重不同的用户展示
- **THEN** 价格、优惠与结算金额完全一致

#### Scenario: 习惯缺失价格不变

- **WHEN** 习惯数据为空或服务降级
- **THEN** 推荐回退规则排序，价格与有习惯数据时一致

### Requirement: 内部权重来源扩展

`/profile/internal/profile` 返回的权重 MUST 支持 `PROFILE_TAG`、`HABIT`、`HABIT_FACTOR` 三类来源；消费方 MUST 按 `source` 区分来源，MUST NOT 把不同来源的权重重复叠加。

#### Scenario: 三类来源同时返回

- **WHEN** 账户同时有画像标签、习惯结论与因素权重
- **THEN** 内部读取按三个来源分别返回，消费方可按来源去重

#### Scenario: 关闭个性化后来源为空

- **WHEN** 个性化已关闭
- **THEN** 内部读取返回空权重，不返回任何来源的历史权重