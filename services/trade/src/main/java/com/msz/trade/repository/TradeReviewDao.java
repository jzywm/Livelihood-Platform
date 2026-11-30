package com.msz.trade.repository;

import com.msz.trade.pojo.entity.TradeReviewEntity;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code trade_review} 域 DAO：包装手工装配的 {@link SqlSessionFactory}（<b>不分片</b>，
 * 无月表路由、无 1003 校验；er.md §5.2「暂不分片」）。
 *
 * <p><b>重复互评口径</b>：{@code insert} 命中 {@code uk_order_reviewer(order_id, reviewer_id)} 时抛
 * {@code org.apache.ibatis.exceptions.PersistenceException}（cause 为 MySQL 唯一键冲突；本工厂不走
 * MyBatis-Spring 的异常翻译），由互评用例翻
 * 3007；{@code countByOrderIdAndReviewer} 供「先判存在再写」的幂等前置使用，但最终唯一性仍以唯一键为准。</p>
 *
 * <p><b>非 final</b>：与 CRED / PROFILE 的 {@code XxxDao} 一致，便于测试替身继承。</p>
 */
public class TradeReviewDao {

    private final SqlSessionFactory sessionFactory;

    public TradeReviewDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 互评落库（{@code uk_order_reviewer} 命中 → {@code PersistenceException}）。 */
    public int insert(TradeReviewEntity review) {
        Objects.requireNonNull(review, "review");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(TradeReviewMapper.class).insert(review);
            session.commit();
            return rows;
        }
    }

    /** 同方互评查询（无记录返回 {@code null}）。 */
    public TradeReviewEntity selectByOrderIdAndReviewer(long orderId, long reviewerId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).selectByOrderIdAndReviewer(orderId, reviewerId);
        }
    }

    /** 同方互评计数（重复互评判定的前置读）。 */
    public long countByOrderIdAndReviewer(long orderId, long reviewerId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).countByOrderIdAndReviewer(orderId, reviewerId);
        }
    }

    /** 订单维度互评单页（{@code idx_order}，时间倒序）。 */
    public List<TradeReviewEntity> selectPageByOrderId(long orderId, int limit, int offset) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).selectPageByOrderId(orderId, limit, offset);
        }
    }

    /** 订单维度互评总数（内部评价读的 {@code reviewCount}）。 */
    public long countByOrderId(long orderId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).countByOrderId(orderId);
        }
    }

    /** 商品维度互评单页（{@code idx_item_created}，时间倒序）：7.2 内部读的列表口径。 */
    public List<TradeReviewEntity> selectPageByItemId(String itemId, int limit, int offset) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).selectPageByItemId(itemId, limit, offset);
        }
    }

    /** 商品维度互评总数（内部评价读的 {@code reviewCount}；无评价为 0）。 */
    public long countByItemId(String itemId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).countByItemId(itemId);
        }
    }

    /** 商品维度好评数（{@code rating >= 4}；{@code positiveRate} 的分子，全量口径）。 */
    public long countPositiveByItemId(String itemId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(TradeReviewMapper.class).countPositiveByItemId(itemId);
        }
    }
}