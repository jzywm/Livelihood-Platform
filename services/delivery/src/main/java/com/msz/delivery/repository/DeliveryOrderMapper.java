package com.msz.delivery.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code delivery_order} 表注解式 Mapper（er.md v1.3 §6.1 / §7.1，<b>本期单表</b>）。
 *
 * <p><b>单表与分表预留</b>（design D5 / er.md §5.2、§5.3）：本期物理表就是 {@code delivery_order}，
 * SQL 写实表名、<b>不注册</b> {@code MonthlyShardingInterceptor}，故 SQL 不会被改写为
 * {@code delivery_order_YYYYMM}。设计目标形态是按订单 {@code created_at} 的 UTC 月份路由；
 * Mapper 方法保留 {@code @ShardingKey} 声明（{@code businessKeyField = "orderId"} 对应
 * er.md 的分片键 {@code order_id}，{@code createdAtField = "createdAt"} 对应路由键），
 * 启用分表时只改路由开关、不改本接口形态。</p>
 *
 * <p><b>关于 {@code orderCreatedAt}</b>：{@code _common} 的 {@link ShardingKey} 没有
 * {@code orderCreatedAtField} 属性（该库已冻结，本组不改），实际可用的路由属性是
 * {@code createdAtField}；因此 er.md §5.3 的 {@code orderCreatedAt} 口径在本接口落为
 * {@code createdAtField = "createdAt"}。INSERT 的 {@code createdAt} 就是订单 {@code created_at}
 * （行载体属性），语义一致；点查方法本期不带该参数（单表无需路由），启用分表时须补
 * 「订单 created_at」入参——<b>不要</b>用 {@code delivery_order_event} 等行内 {@code created_at}。</p>
 *
 * <p><b>金额列</b>：{@code total_amount} / {@code delivery_fee} 本期由库默认 {@code 0.00} 占位，
 * INSERT <b>不写</b>这两列（父 agent 裁决 R4 / 红线 R-01：DELIVERY 不计算、不结算金额）；
 * 查询仍返回两列（一律 {@link java.math.BigDecimal}），便于只读回显。</p>
 *
 * <p>返回类型一律 {@code pojo/entity} 或基础类型（07 号 G-18）；列清单显式书写，禁 {@code SELECT *}。</p>
 */
@Mapper
public interface DeliveryOrderMapper {

    /** er.md §6.1 的 26 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "order_id, trade_order_id, consumer_id, merchant_id, merchant_name, "
            + "merchant_pickup_lng, merchant_pickup_lat, merchant_pickup_detail, "
            + "address_lng, address_lat, address_detail, receiver_name, receiver_phone, items, "
            + "total_amount, delivery_fee, cargo_type, cargo_weight_kg, cargo_volume_m3, "
            + "vehicle_required, remark, status, rider_id, rider_account_id, estimated_at, created_at";

    /**
     * 订单落库（本期单表）。
     *
     * <p>{@code uk_trade_order(trade_order_id)} 命中 → {@code org.apache.ibatis.exceptions.PersistenceException}
     * （cause 为 MySQL 1062 唯一键冲突），由建单用例按 D8 返回首次结果 / 翻 {@code 3008}；
     * {@code trade_order_id} 为 {@code null} 时不参与唯一判定（NULL 豁免，R8）。</p>
     *
     * <p>金额两列不写入（库默认 {@code 0.00}，R4）；{@code createdAt} 显式写入，不依赖库默认，
     * 避免「订单月路由键」在后续启用分表时与库默认时刻不一致。</p>
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Insert("INSERT INTO delivery_order (order_id, trade_order_id, consumer_id, merchant_id, merchant_name, "
            + "merchant_pickup_lng, merchant_pickup_lat, merchant_pickup_detail, "
            + "address_lng, address_lat, address_detail, receiver_name, receiver_phone, items, "
            + "cargo_type, cargo_weight_kg, cargo_volume_m3, vehicle_required, remark, status, "
            + "rider_id, rider_account_id, estimated_at, created_at) "
            + "VALUES (#{orderId}, #{tradeOrderId}, #{consumerId}, #{merchantId}, #{merchantName}, "
            + "#{merchantPickupLng}, #{merchantPickupLat}, #{merchantPickupDetail}, "
            + "#{addressLng}, #{addressLat}, #{addressDetail}, #{receiverName}, #{receiverPhone}, #{items}, "
            + "#{cargoType}, #{cargoWeightKg}, #{cargoVolumeM3}, #{vehicleRequired}, #{remark}, #{status}, "
            + "#{riderId}, #{riderAccountId}, #{estimatedAt}, #{createdAt})")
    int insert(DeliveryOrderEntity order);

    /** 按配送单号点查（{@code PRIMARY KEY(order_id)}）；无该单返回 {@code null}。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_order WHERE order_id = #{orderId}")
    DeliveryOrderEntity selectByOrderId(@Param("orderId") String orderId);

    /** 按交易单号点查（{@code uk_trade_order} 等值，D8 幂等前置判定的读路径）；无该单返回 {@code null}。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM delivery_order WHERE trade_order_id = #{tradeOrderId}")
    DeliveryOrderEntity selectByTradeOrderId(@Param("tradeOrderId") String tradeOrderId);

    /**
     * 条件状态流转（任务 7.1：仅 {@code DELIVERING → DELIVERED}，design D4）。
     *
     * <p><b>为什么带 {@code from_status}</b>：更新条件同时限定「当前状态仍是 {@code fromStatus}」，
     * 两次并发送达只有一次能命中（第二次影响行数为 0），调用方据此翻 {@code 422 + 3007} 并回滚事务，
     * 不会出现「状态被重复推进、事件却写了两条」。返回 0 时调用方必须当成状态冲突，不得当成成功。</p>
     *
     * <p>只改 {@code status} 一列：轨迹/事件/位置等其余数据由各自链路负责，本语句不做顺带更新。</p>
     *
     * @param orderId    配送单号
     * @param fromStatus 期望的当前状态（本期只有 {@code DELIVERING}）
     * @param toStatus   目标状态（本期只有 {@code DELIVERED}）
     * @return 影响行数：1 = 推进成功，0 = 当前状态已不是 {@code fromStatus}
     */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Update("UPDATE delivery_order SET status = #{toStatus} "
            + "WHERE order_id = #{orderId} AND status = #{fromStatus}")
    int updateStatus(@Param("orderId") String orderId,
                     @Param("fromStatus") String fromStatus,
                     @Param("toStatus") String toStatus);

    /** 全表行数（本期单表口径下的「配送单总数」，建单幂等用例断言「不产生第二张单」）。 */
    @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")
    @Select("SELECT COUNT(*) FROM delivery_order")
    long countAll();
}