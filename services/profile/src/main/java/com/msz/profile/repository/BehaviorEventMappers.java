package com.msz.profile.repository;

/**
 * 一个事务内的两张月表 Mapper 视图（事件流水 + 日聚合）。
 *
 * <p>由 {@link BehaviorEventDao#inTransaction} 产出：调用方在<b>同一个</b> {@code SqlSession} 内先判重
 * （{@code behavior_event}）、再写事件（只增）与聚合（{@code ON DUPLICATE KEY UPDATE} 累加），
 * 全部成功才 {@code commit}——不留「事件写了但聚合没计数」的半成品。</p>
 *
 * <p>本类型只做 Mapper 聚合，不含业务判断（幂等判定与授权判定都在
 * {@code application/profile/BehaviorEventService}）。</p>
 *
 * @param event {@code behavior_event} 月表 Mapper
 * @param agg   {@code behavior_daily_agg} 月表 Mapper
 */
public record BehaviorEventMappers(BehaviorEventMapper event, BehaviorDailyAggMapper agg) {
}