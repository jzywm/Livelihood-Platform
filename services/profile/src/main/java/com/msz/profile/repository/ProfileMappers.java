package com.msz.profile.repository;

/**
 * 一个事务内的表 Mapper 视图（design D5「审计与状态变更同事务写入」）。
 *
 * <p>由 {@link ProfileDao#inTransaction} / {@link ProfileDao#runInTransaction} 产出：调用方在
 * 同一个 {@code SqlSession} 内组合 {@code profile} / {@code profile_auth} / {@code profile_audit}
 * 以及习惯两张主表 {@code profile_habit} / {@code profile_habit_factor} 的读写，
 * 全部成功才提交，任一异常则回滚（不留「画像删了但习惯还在」「操作成功但无审计」的半成品）。</p>
 *
 * <p><b>为什么习惯 Mapper 也放进来（任务 4.3 / R6）</b>：删除画像要求习惯与因素<b>同批</b>置
 * {@code DELETED} 且 {@code cleanup_deadline} 与画像<b>完全一致</b>——同一事务、同一时间戳来源是
 * 唯一的实现方式；另开一个 {@code SqlSession} 会退化成两个事务（er.md §3 / §7.6 / §7.7）。</p>
 *
 * <p>本类型只做 Mapper 聚合，不含业务判断；审计动作与明细由应用层决定。</p>
 *
 * @param profile 画像主数据 Mapper
 * @param auth    数据源授权 Mapper
 * @param audit   审计 Mapper（只增不改）
 * @param habit   习惯结论 Mapper（{@code profile_habit}）
 * @param factor  购买影响因素 Mapper（{@code profile_habit_factor}）
 */
public record ProfileMappers(ProfileMapper profile, ProfileAuthMapper auth, ProfileAuditMapper audit,
                             ProfileHabitMapper habit, ProfileHabitFactorMapper factor) {
}