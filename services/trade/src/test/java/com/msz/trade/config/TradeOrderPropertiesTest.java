package com.msz.trade.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.mock.env.MockEnvironment;

/**
 * 父验收 GAP7：{@code trade.fee-rate} 必须落在契约 P-01 的 0.5%~1%，越界 <b>启动期 fail-fast</b>。
 *
 * <p>三条断言链：① 绑定成功（{@code trade.*} 四个键由 {@link Binder} 绑进 record）；
 * ② 边界值 0.005 / 0.01 与区间内 0.0075 可用；③ 越界值在<b>装配 Bean 时</b>抛
 * {@link IllegalStateException}（容器启动失败），而不是带病上线——费率会写进每一张订单，
 * 事后无法靠改配置修正历史数据。</p>
 */
@DisplayName("GAP7：trade.fee-rate 区间校验（[0.005, 0.01]，启动 fail-fast）")
class TradeOrderPropertiesTest {

    @Test
    @DisplayName("绑定：fee-rate/idempotency-ttl/instance-id/worker-id 四键绑定成功，缺失时取缺省")
    void bindsAllOrderProperties() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty("trade.fee-rate", "0.0075")
                .withProperty("trade.idempotency-ttl", "30m")
                .withProperty("trade.instance-id", "trade-test")
                .withProperty("trade.worker-id", "3");

        TradeOrderProperties properties = Binder.get(environment)
                .bind("trade", TradeOrderProperties.class)
                .get();

        assertThat(properties.effectiveFeeRate()).isEqualByComparingTo("0.0075");
        assertThat(properties.effectiveIdempotencyTtl()).isEqualTo(Duration.ofMinutes(30));
        assertThat(properties.effectiveInstanceId()).isEqualTo("trade-test");
        assertThat(properties.effectiveWorkerId()).isEqualTo(3);

        TradeOrderProperties empty = new TradeOrderProperties(null, null, null, null);
        assertThat(empty.effectiveFeeRate()).isEqualByComparingTo(TradeOrderProperties.DEFAULT_FEE_RATE);
        assertThat(empty.effectiveIdempotencyTtl()).isEqualTo(Duration.ofHours(24));
        assertThat(empty.effectiveInstanceId()).isEqualTo("trade-local");
        assertThat(empty.effectiveWorkerId()).isEqualTo(1);
    }

    @Test
    @DisplayName("区间边界 0.005 / 0.01 与区间内 0.0075 均通过")
    void acceptsFeeRateWithinContractRange() {
        for (String value : List.of("0.005", "0.0075", "0.01")) {
            TradeOrderProperties properties = new TradeOrderProperties(
                    new BigDecimal(value), null, null, null);
            assertThat(properties.effectiveFeeRate()).as("费率 %s 在 [0.5%%, 1%%] 内", value)
                    .isEqualByComparingTo(value);
        }
    }

    @Test
    @DisplayName("越界（0.0049 / 0.0101 / 0.02）→ IllegalStateException，且 Bean 装配即失败（启动失败）")
    void rejectsFeeRateOutOfContractRangeAtStartup() {
        for (String value : List.of("0.0049", "0.0101", "0.02")) {
            TradeOrderProperties properties = new TradeOrderProperties(
                    new BigDecimal(value), null, null, null);
            assertThatThrownBy(properties::effectiveFeeRate)
                    .as("费率 %s 越界", value)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("trade.fee-rate");

            assertThatThrownBy(() -> new TradeOrderConfiguration().orderCommandService(
                    null, null, null, null, null, null, null, null, null, null, null, null, null, null,
                    null, properties, null))
                    .as("装配 OrderCommandService 时（应用启动）就该失败，而不是请求期")
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("trade.fee-rate");
        }
    }
}