/**
 * 分表路由（按月分表）的公共约定。
 *
 * <h2>路由口径</h2>
 * <ul>
 *   <li>路由只由业务时间字段（{@code createdAtField}，缺省 {@code createdAt}）的 <b>UTC 月份</b>决定，
 *       与业务键取值、与 ID 是否内嵌时间戳都无关；</li>
 *   <li>落表名 = {@code <tablePrefix> + yyyyMM}；裸表名与前缀由
 *       {@code MonthlyShardingInterceptor.setProperties} 按 {@code tableName} /
 *       {@code tablePrefix} / {@code createdAtField} 配置，缺省值等于历史常量
 *       （{@code wallet_flow} / {@code wallet_flow_}），未配置的下游行为不变；</li>
 *   <li>一个拦截器实例只认一张裸表名，多张月表各注册一个实例；</li>
 *   <li>业务键（{@code circle} / {@code merchant_id} / {@code post_id} 等）写在
 *       {@link com.msz.common.sharding.ShardingKey} 的 {@code businessKeyField} 上，
 *       只作声明与评审依据，不参与路由。</li>
 * </ul>
 *
 * <h2>跨分片约束 · 评审清单（本清单是唯一落地形式，故必须在此处可检索）</h2>
 *
 * <p>不做 SQL 静态校验：在拦截器层解析 SQL 会误伤合法的单表查询、子查询与 {@code <script>} 动态片段，
 * 判错成本高于收益（design.md「Decision Record」#2）。因此约束以约定清单 + 评审把关的形式存在，
 * 提 PR 时须逐条对照：</p>
 *
 * <ul>
 *   <li><b>SC-1 禁止跨分片 JOIN</b>：一条 SQL 只能落一张月表；需要「帖 + 回帖」等跨表读时，
 *       由 {@code forum_reply} 随帖同月分表保证同分片，或拆成两次单表查询在应用层拼装。</li>
 *   <li><b>SC-2 禁止跨分片聚合</b>：{@code COUNT/SUM/AVG} 等聚合不得跨月表进行；
 *       跨月统计走异步任务产出的快照或汇总表，不进 OLTP 主库实时算。</li>
 *   <li><b>SC-3 禁止跨分片事务</b>：一个本地事务只允许写同一个月表；跨月写入须拆成两个事务，
 *       以业务补偿（幂等键 + 状态机）保证最终一致，不得使用分布式事务。</li>
 *   <li><b>SC-4 禁止跨分片页表游标</b>：分页/游标查询必须是单月表内查询；跨月列表按「月份 + 键」
 *       由调用方逐月驱动，不得拼成一条 SQL。</li>
 * </ul>
 *
 * <p>评审注记：以上四条均为「评审清单条目」，不做运行期强制；任何新增 Mapper 若触及任一条，
 * 评审时须在该 PR 中显式说明为何不需要拆表。</p>
 */
package com.msz.common.sharding;
