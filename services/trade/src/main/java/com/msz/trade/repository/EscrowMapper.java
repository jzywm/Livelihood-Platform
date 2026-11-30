package com.msz.trade.repository;

import com.msz.common.sharding.ShardingKey;
import com.msz.trade.pojo.entity.EscrowEntity;
import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code escrow} 表注解式 Mapper：对应 {@code services/trade/docs/er.md} §6.2 数据字典 /
 * §7.2 表设计说明书（货款托管，<b>随订单同分片按月分表</b>）。
 *
 * <p><b>分表口径</b>（er.md §5.2 / §5.3）：物理表 {@code escrow_YYYYMM}，分片键
 * {@code buyer_id}（冗余自订单）+ {@code created_at}；SQL 写裸表名 {@code escrow}，由月表拦截器
 * 按 {@code createdAt} 的 UTC 月份改写。托管与订单落同一个月表，订单 + 托管详情聚合不跨分片 JOIN。</p>
 *
 * <p><b>声明约束</b>：月表方法标
 * {@code @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")}，
 * {@code createdAt} 必须是 {@link LocalDateTime}（UTC 墙钟）；凡走本 Mapper 的方法都必须带
 * {@code createdAt}（父 agent Ruling 7），缺参由 {@code EscrowDao} 前置校验抛 1003。</p>
 *
 * <p><b>索引口径</b>（er.md §7.2）：{@code PRIMARY KEY(escrow_id)}、{@code UNIQUE KEY uk_order(order_id)}
 * （1:1）、{@code UNIQUE KEY uk_channel_order_no(channel_order_no)}（NULL 豁免）、
 * {@code KEY idx_buyer_created(buyer_id, created_at)}。</p>
 */
public interface EscrowMapper {

    /** er.md §6.2 的 8 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "escrow_id, order_id, buyer_id, status, amount, channel_order_no, hash, created_at";

    /**
     * 托管落库（与订单同一个 session 内写，保证「下单即托管」不出现半成品，er.md §4）。
     *
     * <p>{@code uk_order(order_id)} 命中说明同一订单重复冻结托管，由用例翻 3008/3007。</p>
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Insert("INSERT INTO escrow (escrow_id, order_id, buyer_id, status, amount, channel_order_no, hash, "
            + "created_at) VALUES (#{escrowId}, #{orderId}, #{buyerId}, #{status}, #{amount}, "
            + "#{channelOrderNo}, #{hash}, #{createdAt})")
    int insert(EscrowEntity escrow);

    /** 按订单查托管（{@code uk_order} 点查；{@code createdAt} 只参与路由，不进 WHERE）。 */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Select("SELECT " + COLUMNS + " FROM escrow WHERE order_id = #{orderId} AND buyer_id = #{buyerId}")
    EscrowEntity selectByOrderId(@Param("orderId") long orderId,
                                 @Param("buyerId") long buyerId,
                                 @Param("createdAt") LocalDateTime createdAt);

    /**
     * 托管状态条件更新（取消订单的「释放托管」，design D5 / Ruling 6）。
     *
     * <p>{@code UPDATE ... WHERE order_id = ? AND status = <期望旧值>}：以影响行数判定，
     * 0 行说明托管不存在或已被别的动作改走。状态值只取 er.md §6.2 的既有枚举
     * （{@code FROZEN → REFUNDED}，钱回到买家；<b>不</b>自造状态字符串）。</p>
     *
     * @return 影响行数（1 = 释放成功；0 = 未命中）
     */
    @ShardingKey(businessKeyField = "buyerId", createdAtField = "createdAt")
    @Update("UPDATE escrow SET status = #{targetStatus} "
            + "WHERE order_id = #{orderId} AND status = #{expectedStatus}")
    int updateStatusByOrderId(@Param("orderId") long orderId,
                              @Param("expectedStatus") String expectedStatus,
                              @Param("targetStatus") String targetStatus,
                              @Param("buyerId") long buyerId,
                              @Param("createdAt") LocalDateTime createdAt);
}