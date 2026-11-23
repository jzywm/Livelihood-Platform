package com.msz.profile.repository;

/**
 * 一个写事务内的两张习惯表 Mapper 视图（{@code profile_habit} + {@code profile_habit_factor}）。
 *
 * <p>由 {@link HabitRecomputeDao#inWriteTransaction} 产出：调用方在<b>同一个</b> {@code SqlSession} 内
 * 覆盖写习惯与因素，全部成功才 {@code commit}——不留「习惯写了但因素没写」的半成品（design D4：
 * 一次重算的结论是一个整体）。</p>
 *
 * <p>本类型只做 Mapper 聚合，不含业务判断（哪些行可覆盖、哪些跳过在
 * {@code application/profile/HabitRecomputeService}）。</p>
 *
 * @param habit  {@code profile_habit} Mapper
 * @param factor {@code profile_habit_factor} Mapper
 */
public record HabitMappers(ProfileHabitMapper habit, ProfileHabitFactorMapper factor) {
}