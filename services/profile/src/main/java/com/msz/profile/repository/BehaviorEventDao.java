package com.msz.profile.repository;

import java.util.Objects;
import java.util.function.Function;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * 行为事件域的 DAO：包装手工装配的 {@link SqlSessionFactory}，持有<b>两张月表</b>的会话与事务边界
 * （任务 2.2；design D2）。
 *
 * <p><b>为什么单独一个 DAO 而不是塞进 {@link ProfileDao}</b>：{@code ProfileMappers} 固定是三张主数据表
 * 的视图，行为月表的读写不参与画像四权事务；单独开一个会话边界更清楚，也避免把
 * {@code profile_habit} 之外的写路径混进四权用例。两张月表的写入必须同事务（事件 + 聚合），故由
 * {@link #inTransaction} 一次 {@code commit}。</p>
 *
 * <p><b>幂等</b>：判重查询与两次写入在<b>同一</b> {@code SqlSession}（{@code LocalCacheScope.STATEMENT}，
 * 不读旧缓存）；命中 {@code uk_account_source_event} 时应用层直接返回去重结果，不再写聚合
 * （{@code er.md} §6.4 / §7.4，R1：幂等落 DB 层，不用 Redis）。</p>
 *
 * <p><b>非 final</b>：与 CRED / 本服务其余 {@code XxxDao} 一致，便于测试替身继承
 * （接口形态会违反 G-07「{@code repository/} 下接口名以 Mapper 结尾」）。</p>
 */
public class BehaviorEventDao {

    private final SqlSessionFactory sessionFactory;

    public BehaviorEventDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 在同一事务内执行两张月表的读写并返回结果。
     *
     * <p>会话口径与 {@link ProfileDao#inTransaction} 相同：正常返回后 {@code commit()}；工作体抛异常时
     * {@code try-with-resources} 的 {@code close()} 不提交即回滚。</p>
     *
     * @param work 事务体（判重 + 写事件 + 幂等累加聚合）
     * @param <T>  返回值类型
     * @return {@code work} 的返回值
     */
    public <T> T inTransaction(Function<BehaviorEventMappers, T> work) {
        Objects.requireNonNull(work, "work");
        try (SqlSession session = sessionFactory.openSession()) {
            T result = work.apply(mappersOf(session));
            session.commit();
            return result;
        }
    }

    private static BehaviorEventMappers mappersOf(SqlSession session) {
        return new BehaviorEventMappers(
                session.getMapper(BehaviorEventMapper.class),
                session.getMapper(BehaviorDailyAggMapper.class));
    }
}