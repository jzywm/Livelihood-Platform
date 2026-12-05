package com.msz.delivery.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code delivery_order_event} 表注解式 Mapper（er.md v1.3 §6.2 / §7.2，<b>本期单表</b>）。
 *
 * <p><b>只增不改</b>（P-02 / er.md §7.2）：本接口<b>只有追加与读取</b>，没有 UPDATE / DELETE
 * 语句——事件行写入后不得变更，仓储见 {@link DeliveryOrderEventRepository}。</p>
 *
 * <p><b>单表与分表预留</b>（design D5 / er.md §5.2、§5.3）：本期物理表就是
 * {@code delivery_order_event}，不注册 {@code MonthlyShardingInterceptor}；设计目标形态为随单同月分表，
 * 分片键 {@code order_id} + 路由键「订单 {@code created_at}」。Mapper 方法保留 {@code @ShardingKey}
 * 声明（{@code businessKeyField = "orderId"}、{@code createdAtField = "createdAt"} 为注解默认值；
 * {@code _common} 无 {@code orderCreatedAtField} 属性）。<b>行内 {@code created_at} 是入账时间，
 * 不是路由键</b>：启用分表时这里要传的是订单的 {@code created_at}，不能拿事件行的 {@code createdAt} 代替。</p>
 *
 * <p>返回类型一律 {@code pojo/entity} 或基础类型（07 号 G-18）；列清单显式书写，禁 {@code SELECT *}。</p>
 */
@Mapper
public interface DeliveryOrderEventMapper {

    /** er.md §6.2 的 10 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "event_id, order_id, action, from_status, to_status, operator_type, operator_id, "
            + "reason, occurred_at, created_at";

    /**
     * 事件追加（只增不改；同一事务内与订单状态变更一同提交，避免「状态变了但时间轴缺失」）。
     *
     * <p>{@code eventId} 由雪花号源生成；{@code occurredAt} 是业务发生时刻、{@code createdAt} 是落库时刻，
     * 两者都显式写入（不依赖库默认，避免 UTC/本地时区混存）。</p>
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Insert("INSERT INTO delivery_order_event (event_id, order_id, action, from_status, to_status, "
            + "operator_type, operator_id, reason, occurred_at, created_at) "
            + "VALUES (#{eventId}, #{orderId}, #{action}, #{fromStatus}, #{toStatus}, "
            + "#{operatorType}, #{operatorId}, #{reason}, #{occurredAt}, #{createdAt})")
    int insert(DeliveryOrderEventEntity event);

    /** 单订单全部事件（{@code idx_order_created}：按入账时间升序，再以 event_id 稳定排序）。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_order_event WHERE order_id = #{orderId} "
            + "ORDER BY created_at ASC, event_id ASC")
    List<DeliveryOrderEventEntity> selectByOrderId(@Param("orderId") String orderId);

    /** 单订单事件数（「两次追加后行数为 2」的断言与时间轴空判定）。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT COUNT(*) FROM delivery_order_event WHERE order_id = #{orderId}")
    long countByOrderId(@Param("orderId") String orderId);
}