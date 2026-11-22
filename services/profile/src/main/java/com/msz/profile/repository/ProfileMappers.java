package com.msz.profile.repository;

/**
 * 一个事务内的三张表 Mapper 视图（design D5「审计与状态变更同事务写入」）。
 *
 * <p>由 {@link ProfileDao#inTransaction} / {@link ProfileDao#runInTransaction} 产出：调用方在
 * 同一个 {@code SqlSession} 内组合 {@code profile} / {@code profile_auth} / {@code profile_audit}
 * 的写操作，全部成功才提交，任一异常则回滚（不留「操作成功但无审计」的半成品）。</p>
 *
 * <p>本类型只做 Mapper 聚合，不含业务判断；审计动作与明细由应用层决定。</p>
 *
 * @param profile 画像主数据 Mapper
 * @param auth    数据源授权 Mapper
 * @param audit   审计 Mapper（只增不改）
 */
public record ProfileMappers(ProfileMapper profile, ProfileAuthMapper auth, ProfileAuditMapper audit) {
}