package com.msz.trade.testsupport;

import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 履约时效用例的行工厂（任务 5.2 ~ 5.4）：直接造订单 / 托管 / 首条事件，绕过下单用例。
 *
 * <p><b>为什么绕过下单</b>：要验证的是「超时 15 分钟 / 超期 48 小时」的扫描与条件更新，
 * 订单需要用「过去的时刻」落库（{@code created_at = now - 20m}、{@code shipped_at = now - 49h}），
 * 而真实下单只会写当前时刻。故用例直接构造实体落库（生产 DAO 的
 * {@code insertWithEscrowAndEvent} 与真实 SQL 一致，条件更新仍走生产代码）。</p>
 *
 * <p>口径与 {@code OrderCommandMysqlTest} 的种子一致：{@code total_amount = 128.50}、
 * {@code fee_rate = 0.01}（货款 127.215 → 服务费 1.29、货款 127.21，便于断言分账金额）。</p>
 */
public final class AutoFlowSeeds {

    /** 订单总额（分账断言的基数）。 */
    public static final BigDecimal AMOUNT = new BigDecimal("128.50");

    /** 服务费率（订单行冻结值）。 */
    public static final BigDecimal FEE_RATE = new BigDecimal("0.01");

    private AutoFlowSeeds() {
    }

    /**
     * 订单行。
     *
     * @param orderId   订单 ID
     * @param buyerId   买家（托管分片键）
     * @param createdAt 下单时刻（决定月表；超时关单的判定依据）
     * @param status    当前状态
     * @param shippedAt 发货时刻（待验收超期判定的 {@code COALESCE} 首选值；非发货态传 {@code null}）
     * @param idemKey   幂等键（同库唯一种子；{@code null} 也允许）
     */
    public static OrderEntity order(long orderId, long buyerId, LocalDateTime createdAt, String status,
                                    LocalDateTime shippedAt, String idemKey) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(2001L);
        order.setItemId("item_auto_flow");
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(AMOUNT);
        order.setFeeRate(FEE_RATE);
        order.setStatus(status);
        order.setShippedAt(shippedAt);
        order.setIdemKey(idemKey);
        order.setReceiverName("李四");
        order.setReceiverPhone("13800138000");
        order.setReceiverAddress("河北省石家庄市裕华区 XX 路 88 号");
        order.setCreatedAt(createdAt);
        return order;
    }

    /** 托管行（与订单同月表、1:1，金额 = 订单总额）。 */
    public static EscrowEntity escrow(long escrowId, long orderId, long buyerId, LocalDateTime createdAt,
                                      String status) {
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(escrowId);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus(status);
        escrow.setAmount(AMOUNT);
        escrow.setHash("auto-flow-seed-hash");
        escrow.setCreatedAt(createdAt);
        return escrow;
    }

    /** 首条 {@code CREATED} 事件（真实下单必然写的那一条，让时间轴从下单起算）。 */
    public static OrderEventEntity createdEvent(long eventId, long orderId, long buyerId, LocalDateTime at) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(eventId);
        event.setOrderId(orderId);
        event.setEventType("CREATED");
        event.setActorRole("CONSUMER");
        event.setActorId(buyerId);
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        return event;
    }

    /** 平台服务费（{@code 128.50 × 0.01 = 1.285 → 1.29}，与 {@code OrderAmounts} 同口径）。 */
    public static BigDecimal expectedFeeAmount() {
        return new BigDecimal("1.29");
    }

    /** 卖方货款（{@code 128.50 - 1.29 = 127.21}，差额法保证两项相加等于总额）。 */
    public static BigDecimal expectedGoodsAmount() {
        return new BigDecimal("127.21");
    }
}