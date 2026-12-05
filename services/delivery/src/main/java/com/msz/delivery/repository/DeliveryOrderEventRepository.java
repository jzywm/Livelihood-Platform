package com.msz.delivery.repository;

import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Repository;

/**
 * {@code delivery_order_event} 事件仓储：<b>只增不改（append-only）</b>。
 *
 * <p><b>契约</b>（P-02 / er.md §7.2 / design D5）：事件行一旦写入即不可变更、不可删除，因此本类
 * <b>只提供追加（{@link #append}）与读取</b>，<b>没有</b> {@code update*} / {@code delete*} /
 * {@code save*}（save-or-update）/ {@code upsert} / {@code modify} 等任何会改写既有行的方法；
 * 唯一键冲突也不做「覆盖写」降级。治理审计（L-04）要求「谁在什么时候做了什么」不可篡改，
 * 库层回收 UPDATE/DELETE 写权限属部署动作（er.md §7.2「应用层禁 UPDATE/DELETE，库层回收写权限」），
 * 本类是应用层的执行点；这条约束由 {@code DeliveryOrderEventRepositoryContractTest} 反射断言守护。</p>
 *
 * <p><b>会话边界</b>：一方法一 session；{@code append} 提交后才返回。需要与订单状态变更同事务时
 * （任务 4.2 建单、7.1 送达），调用方应把 {@link DeliveryOrderEventMapper} 放进自己的 session
 * 一次提交，而不是连着调用本类的 {@code append}——否则会出现「状态变了、事件没落」或反向的半成品。</p>
 *
 * <p>本类不是接口：07 号 G-07 要求 {@code repository/} 下的接口名以 {@code Mapper} 结尾，
 * 而本类是带会话边界的仓储实现（与 ACC/CRED/PROD/TRADE 的 {@code *Dao} 同构）。</p>
 */
@Repository
public class DeliveryOrderEventRepository {

    private final SqlSessionFactory sessionFactory;

    public DeliveryOrderEventRepository(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 追加一条事件（只增不改）。
     *
     * @param event 事件行（{@code eventId}/{@code occurredAt} 由调用方给出）
     * @return 影响行数（1）
     */
    public int append(DeliveryOrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(DeliveryOrderEventMapper.class).insert(event);
            session.commit();
            return rows;
        }
    }

    /** 单订单事件时间轴（{@code created_at} 升序、{@code event_id} 稳定排序；无事件返回空列表）。 */
    public List<DeliveryOrderEventEntity> listByOrderId(String orderId) {
        Objects.requireNonNull(orderId, "orderId");
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(DeliveryOrderEventMapper.class).selectByOrderId(orderId);
        }
    }

    /** 单订单事件数（时间轴空判定 / 「两次追加后行数为 2」）。 */
    public long countByOrderId(String orderId) {
        Objects.requireNonNull(orderId, "orderId");
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(DeliveryOrderEventMapper.class).countByOrderId(orderId);
        }
    }
}