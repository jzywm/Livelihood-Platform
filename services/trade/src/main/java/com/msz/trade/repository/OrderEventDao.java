package com.msz.trade.repository;

import com.msz.trade.pojo.entity.OrderEventEntity;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code order_event} 域 DAO：包装手工装配的 {@link SqlSessionFactory}（<b>不分片</b>，
 * design D2；无月表路由、无 1003 校验）。
 *
 * <p><b>时间轴口径</b>：{@code selectByOrderIdOrderByOccurredAt} 按 {@code occurred_at} 升序返回全部事件，
 * 无事件返回空列表（spec.md「无事件返回空数组」由用例把空列表装配成 {@code events: []}，不得换成 404）。</p>
 *
 * <p><b>非 final</b>：与 CRED / PROFILE 的 {@code XxxDao} 一致，便于测试替身继承。</p>
 */
public class OrderEventDao {

    private final SqlSessionFactory sessionFactory;

    public OrderEventDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 事件落库（{@code occurredAt} / {@code createdAt} 由调用方显式给出，不依赖库默认值）。 */
    public int insert(OrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(OrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    /** 单订单时间轴（{@code occurred_at} 升序；无事件返回空列表）。 */
    public List<OrderEventEntity> selectByOrderIdOrderByOccurredAt(long orderId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderEventMapper.class).selectByOrderIdOrderByOccurredAt(orderId);
        }
    }

    /** 单订单事件数（时间轴为空判定）。 */
    public long countByOrderId(long orderId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderEventMapper.class).countByOrderId(orderId);
        }
    }

    /** 单订单某类型首条事件（支付幂等取首次 {@code paidAt}）；无则 {@code null}。 */
    public OrderEventEntity selectFirstByOrderIdAndEventType(long orderId, String eventType) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderEventMapper.class)
                    .selectFirstByOrderIdAndEventType(orderId, eventType);
        }
    }

    /** 单订单某类型事件数（断言「重复支付不新增 PAID 事件」等）。 */
    public long countByOrderIdAndEventType(long orderId, String eventType) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(OrderEventMapper.class)
                    .countByOrderIdAndEventType(orderId, eventType);
        }
    }
}