package com.msz.trade.repository;

import com.msz.trade.pojo.entity.OrderEventEntity;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code order_event} 表注解式 Mapper：对应 design D2（{@code er.md} 漏项，本变更补表，
 * <b>不分片</b>）。
 *
 * <p>不分片，故不标 {@code @ShardingKey}；SQL 写物理表名 {@code order_event}，不经月表拦截器改写
 * （裸表名 {@code order} 的拦截器用词边界匹配，{@code order_event} 因 {@code _} 属单词字符不会命中）。</p>
 *
 * <p><b>时间轴口径</b>（spec.md「订单时间轴」）：按 {@code occurred_at} 升序返回该订单全部事件；
 * {@code idx_order_time(order_id, occurred_at)} 覆盖该扫描，无需额外排序索引。</p>
 */
public interface OrderEventMapper {

    /** design D2 / Ruling 5 的 8 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "event_id, order_id, event_type, actor_role, actor_id, note, occurred_at, created_at";

    /**
     * 事件落库（订单状态流转的同一事务内写，保证「状态变了但时间轴缺失」不出现半成品）。
     *
     * <p>{@code eventId} 由全局号源（雪花）生成；{@code occurredAt} 是业务发生时刻，
     * {@code createdAt} 是落库时刻，两者都显式写入（不依赖库默认值，避免 UTC/本地时区混存）。</p>
     */
    @Insert("INSERT INTO order_event (event_id, order_id, event_type, actor_role, actor_id, note, "
            + "occurred_at, created_at) VALUES (#{eventId}, #{orderId}, #{eventType}, #{actorRole}, "
            + "#{actorId}, #{note}, #{occurredAt}, #{createdAt})")
    int insert(OrderEventEntity event);

    /** 单订单时间轴（{@code occurred_at} 升序；无事件返回空列表而非 {@code null}）。 */
    @Select("SELECT " + COLUMNS + " FROM order_event WHERE order_id = #{orderId} "
            + "ORDER BY occurred_at ASC, event_id ASC")
    List<OrderEventEntity> selectByOrderIdOrderByOccurredAt(@Param("orderId") long orderId);

    /** 单订单事件数（时间轴为空判定 / 无事件回空数组的用例）。 */
    @Select("SELECT COUNT(*) FROM order_event WHERE order_id = #{orderId}")
    long countByOrderId(@Param("orderId") long orderId);

    /**
     * 单订单「某类型首条事件」（按 {@code occurred_at} 升序取第一行）。
     *
     * <p>用途：{@code order} 表没有 {@code paid_at} 列（er.md §6.1），支付幂等要求的「首次
     * {@code paidAt} 且不改写」以首条 {@code PAID} 事件的 {@code occurred_at} 为权威值
     * （design D2 事件后状态派生的同口径）。</p>
     *
     * @param orderId   订单 ID
     * @param eventType 事件类型（本组用 {@code PAID}）
     * @return 首条事件；无则 {@code null}
     */
    @Select("SELECT " + COLUMNS + " FROM order_event WHERE order_id = #{orderId} "
            + "AND event_type = #{eventType} ORDER BY occurred_at ASC, event_id ASC LIMIT 1")
    OrderEventEntity selectFirstByOrderIdAndEventType(@Param("orderId") long orderId,
                                                      @Param("eventType") String eventType);

    /** 单订单某类型事件数（支付幂等「不新增 PAID 事件」/ 时间轴条数的断言用）。 */
    @Select("SELECT COUNT(*) FROM order_event WHERE order_id = #{orderId} AND event_type = #{eventType}")
    long countByOrderIdAndEventType(@Param("orderId") long orderId,
                                    @Param("eventType") String eventType);
}