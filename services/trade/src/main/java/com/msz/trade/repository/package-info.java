/**
 * 持久化访问：MyBatis Mapper 接口、DAO 与持久化支撑类（07 号 §2.9）。
 *
 * <p>接口名一律以 {@code Mapper} 结尾（G-07）；Mapper 方法只进 {@code pojo/entity}、
 * 不得返回 {@code *View} / {@code *Body}（G-18）。{@code order} / {@code escrow} 按月分表
 * （物理表 {@code order_YYYYMM} / {@code escrow_YYYYMM}），分片键 {@code buyer_id} + {@code created_at}；
 * 裸表名由 {@code com.msz.common.sharding.MonthlyShardingInterceptor} 按 {@code createdAt} 的 UTC
 * 月份改写（两个月表拦截器实例，装配见 {@code config/TradeShardingConfiguration}）。</p>
 *
 * <p>本包内容：{@code OrderMapper} / {@code EscrowMapper} / {@code TradeReviewMapper} /
 * {@code OrderEventMapper}（一表一个，{@code order_event} 见 design D2）+ 对应 {@code *Dao}
 * （会话与事务边界）+ {@link com.msz.trade.repository.TradeDaoSupport}（MyBatis 工厂）+
 * {@link com.msz.trade.repository.ShardingKeySupport}（月表入口缺 {@code createdAt} → 1003）。</p>
 */
package com.msz.trade.repository;