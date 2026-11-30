package com.msz.trade.repository;

import com.msz.trade.pojo.entity.EscrowEntity;
import java.time.LocalDateTime;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code escrow} 域 DAO：包装手工装配的 {@link SqlSessionFactory}，在月表入口做分片键校验
 * （父 agent Ruling 3 方案 a）。
 *
 * <p>与 {@link OrderDao} 同口径：写一方法一 session 后提交、读用完即关；
 * {@code createdAt} 缺失 → 1003 且不落库。托管与订单必须落同一个月表（{@code buyer_id} 冗余自订单），
 * 因此下单用例应把 {@code order.createdAt} 原样传给托管，不得各自取「当前时间」。</p>
 *
 * <p><b>非 final</b>：与 CRED / PROFILE 的 {@code XxxDao} 一致，便于测试替身继承。</p>
 */
public class EscrowDao {

    private final SqlSessionFactory sessionFactory;

    public EscrowDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 托管落库（按 {@code createdAt} 的 UTC 月份路由到 {@code escrow_YYYYMM}）。
     *
     * <p>{@code uk_order(order_id)} 命中 → {@code org.apache.ibatis.exceptions.PersistenceException}（cause 为
     * MySQL 唯一键冲突；重复冻结托管，用例翻
     * 3008/3007）；{@code createdAt} 缺失 → 1003（不落库）。</p>
     */
    public int insert(EscrowEntity escrow) {
        Objects.requireNonNull(escrow, "escrow");
        ShardingKeySupport.requireCreatedAt("escrow", escrow.getCreatedAt());
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(EscrowMapper.class).insert(escrow);
            session.commit();
            return rows;
        }
    }

    /** 按订单查托管（{@code uk_order} 点查；{@code createdAt} 只用于路由）。 */
    public EscrowEntity selectByOrderId(long orderId, long buyerId, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("escrow", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(EscrowMapper.class).selectByOrderId(orderId, buyerId, createdAt);
        }
    }

    /**
     * 条件更新托管状态（{@code WHERE order_id = ? AND status = <期望旧值>}）。
     *
     * <p>取消订单时把 {@code FROZEN → REFUNDED}：以影响行数判定，0 行说明托管不存在或状态已变，
     * 由调用方记 ERROR 并中止（不静默成功）。</p>
     *
     * @return 影响行数；0 = 未命中
     */
    public int updateStatusByOrderId(long orderId, String expectedStatus, String targetStatus,
                                     long buyerId, LocalDateTime createdAt) {
        ShardingKeySupport.requireCreatedAt("escrow", createdAt);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(EscrowMapper.class)
                    .updateStatusByOrderId(orderId, expectedStatus, targetStatus, buyerId, createdAt);
            session.commit();
            return rows;
        }
    }
}