package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.3 的金额类型守门（父 agent Ruling 4 / design D13）：<b>实体金额字段必须是
 * {@link BigDecimal}</b>，不得出现 {@code double} / {@code float} / {@code Double} / {@code Float}。
 *
 * <p>这是<b>不连库</b>的静态检查：挡住「把实体改成 double 更快」这类回退。真实库的十进制往返
 * （{@code decimal(18,2)} 读回仍是 {@link BigDecimal}、{@code toPlainString()} 精度不被吞）
 * 见 {@code TradeDataMysqlTest#amountRoundTripKeepsDecimal18_2Precision}。</p>
 */
class TradeEntityAmountTypesTest {

    @Test
    @DisplayName("金额/费率字段一律 BigDecimal：order.totalAmount、order.feeRate、escrow.amount")
    void amountFieldsAreBigDecimal() throws NoSuchFieldException {
        assertThat(typeOf(OrderEntity.class, "totalAmount")).isEqualTo(BigDecimal.class);
        assertThat(typeOf(OrderEntity.class, "feeRate")).isEqualTo(BigDecimal.class);
        assertThat(typeOf(EscrowEntity.class, "amount")).isEqualTo(BigDecimal.class);
    }

    @Test
    @DisplayName("实体里不存在 double / float 字段（禁止浮点中转）")
    void noFloatingPointFields() {
        for (Class<?> entity : List.of(OrderEntity.class, EscrowEntity.class)) {
            for (Field field : entity.getDeclaredFields()) {
                assertThat(field.getType())
                        .as("%s.%s 不得是浮点类型", entity.getSimpleName(), field.getName())
                        .isNotIn(double.class, float.class, Double.class, Float.class);
            }
        }
    }

    @Test
    @DisplayName("BigDecimal 精度不被吞：12.30 与 0.0125 的 toPlainString 原样保留（不转 double）")
    void scaleIsPreservedInMemory() {
        OrderEntity order = new OrderEntity();
        order.setTotalAmount(new BigDecimal("12.30"));
        order.setFeeRate(new BigDecimal("0.0125"));

        assertThat(order.getTotalAmount()).isInstanceOf(BigDecimal.class);
        assertThat(order.getTotalAmount().toPlainString()).isEqualTo("12.30");
        assertThat(order.getFeeRate().toPlainString()).isEqualTo("0.0125");
    }

    private static Class<?> typeOf(Class<?> entity, String fieldName) throws NoSuchFieldException {
        return entity.getDeclaredField(fieldName).getType();
    }
}