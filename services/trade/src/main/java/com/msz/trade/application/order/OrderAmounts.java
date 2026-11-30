package com.msz.trade.application.order;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Objects;

/**
 * 订单金额拆分口径（design D10 实现回注 / Ruling 8）：
 * {@code feeAmount = round(total_amount × fee_rate, 2)}、{@code goodsAmount = total_amount − feeAmount}。
 *
 * <p><b>为什么单独成一个类</b>：同一组金额要出现在两处——验收时传给 {@code SplitPort.execute} 的
 * {@code SplitCommand}，以及 {@code GET /trade/orders/{orderId}} 的 {@code split} 字段。两处若各算一遍，
 * 一旦舍入方式不同就会出现「放款金额」与「详情展示金额」不一致；收敛到一处后口径只有一个。</p>
 *
 * <p><b>精度</b>：一律 {@link BigDecimal}、{@link RoundingMode#HALF_UP}、{@code scale=2}，
 * 与库表 {@code decimal(18,2)} 和契约 {@code type: number} 对齐（design D13，禁止 {@code double} 中转）。
 * 服务费向上舍入到分、货款取差额，保证两者相加恒等于订单总额（不产生 1 分钱对不上）。</p>
 */
public final class OrderAmounts {

    /** 金额小数位（er.md §6.1 {@code decimal(18,2)}）。 */
    public static final int AMOUNT_SCALE = 2;

    private OrderAmounts() {
    }

    /**
     * 平台服务费 = 订单总额 × 服务费率，按分四舍五入。
     *
     * @param totalAmount 订单总额（非空，元）
     * @param feeRate     服务费率（非空，0.005~0.01）
     * @return 服务费（scale=2）
     */
    public static BigDecimal feeAmount(BigDecimal totalAmount, BigDecimal feeRate) {
        Objects.requireNonNull(totalAmount, "totalAmount");
        Objects.requireNonNull(feeRate, "feeRate");
        return totalAmount.multiply(feeRate).setScale(AMOUNT_SCALE, RoundingMode.HALF_UP);
    }

    /**
     * 卖方货款 = 订单总额 − 平台服务费（差额法，保证两项相加等于总额）。
     *
     * @param totalAmount 订单总额（非空，元）
     * @param feeAmount   平台服务费（非空，元）
     * @return 卖方货款（scale=2）
     */
    public static BigDecimal goodsAmount(BigDecimal totalAmount, BigDecimal feeAmount) {
        Objects.requireNonNull(totalAmount, "totalAmount");
        Objects.requireNonNull(feeAmount, "feeAmount");
        return totalAmount.subtract(feeAmount).setScale(AMOUNT_SCALE, RoundingMode.HALF_UP);
    }
}