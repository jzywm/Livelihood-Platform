package com.msz.trade.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.application.schedule.OrderAutoFlowPolicy;
import java.time.Duration;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.mock.env.MockEnvironment;

/**
 * 任务 5.1 ~ 5.4 的配置口径：{@code trade.schedule.*} 六个键能绑进 record、缺省即 spec 值、非法值回落。
 *
 * <p><b>为什么值得钉</b>：两个时间阈值是 spec 的硬数字（15 分钟 / 48 小时），而 {@code @Scheduled} 的
 * 频率与首次延迟是字符串占位（{@code ${trade.schedule.scan-interval-ms:60000}}）。配置写错时
 * 后台任务会「静默按错的值跑」——订单被提前关掉或永远不关，都不会有任何 4xx/5xx 提醒。
 * 故在这里补三条：① 正常绑定；② 省略时取缺省（= yml 的缺省值 = spec 口径）；
 * ③ 0 / 负数 / {@code null} 回落缺省而不是「关掉扫描」。</p>
 */
@DisplayName("任务 5.1-5.4：trade.schedule.* 绑定与缺省口径")
class TradeSchedulePropertiesTest {

    @Test
    @DisplayName("绑定：阈值 / 扫描间隔 / 首次延迟 / 单轮量 / 租约时长六键绑定成功")
    void bindsAllScheduleProperties() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty("trade.schedule.pay-timeout", "20m")
                .withProperty("trade.schedule.acceptance-timeout", "72h")
                .withProperty("trade.schedule.scan-interval-ms", "30000")
                .withProperty("trade.schedule.initial-delay-ms", "5000")
                .withProperty("trade.schedule.batch-size", "50")
                .withProperty("trade.schedule.lease-ttl", "2m");

        TradeScheduleProperties properties = Binder.get(environment)
                .bind("trade.schedule", TradeScheduleProperties.class)
                .get();

        assertThat(properties.payTimeout()).isEqualTo(Duration.ofMinutes(20));
        assertThat(properties.acceptanceTimeout()).isEqualTo(Duration.ofHours(72));
        assertThat(properties.effectiveScanIntervalMs()).isEqualTo(30_000);
        assertThat(properties.effectiveInitialDelayMs()).isEqualTo(5_000);
        assertThat(properties.effectiveLeaseTtl()).isEqualTo(Duration.ofMinutes(2));

        OrderAutoFlowPolicy policy = properties.toPolicy();
        assertThat(policy.payTimeout()).isEqualTo(Duration.ofMinutes(20));
        assertThat(policy.acceptanceTimeout()).isEqualTo(Duration.ofHours(72));
        assertThat(policy.batchSize()).isEqualTo(50);
    }

    @Test
    @DisplayName("缺省：省略全部键时取 spec 口径（15 分钟 / 48 小时 / 60s / 60s / 100 行 / 5 分钟）")
    void emptyPropertiesFallBackToSpecDefaults() {
        TradeScheduleProperties empty = new TradeScheduleProperties(null, null, null, null, null, null);

        assertThat(empty.toPolicy().payTimeout()).isEqualTo(Duration.ofMinutes(15));
        assertThat(empty.toPolicy().acceptanceTimeout()).isEqualTo(Duration.ofHours(48));
        assertThat(empty.toPolicy().batchSize()).isEqualTo(100);
        assertThat(empty.effectiveScanIntervalMs()).isEqualTo(60_000);
        assertThat(empty.effectiveInitialDelayMs()).isEqualTo(60_000);
        assertThat(empty.effectiveLeaseTtl()).isEqualTo(Duration.ofMinutes(5));
    }

    @Test
    @DisplayName("非法值回落缺省：0 / 负数不会被当成「关掉扫描」")
    void invalidValuesFallBack() {
        TradeScheduleProperties invalid = new TradeScheduleProperties(
                Duration.ZERO, Duration.ofHours(-1), 0, -1, 0, Duration.ofSeconds(-5));

        assertThat(invalid.toPolicy().payTimeout()).as("0 阈值会关掉全部待支付订单，必须回落 15 分钟")
                .isEqualTo(Duration.ofMinutes(15));
        assertThat(invalid.toPolicy().acceptanceTimeout()).isEqualTo(Duration.ofHours(48));
        assertThat(invalid.toPolicy().batchSize()).isEqualTo(100);
        assertThat(invalid.effectiveScanIntervalMs()).isEqualTo(60_000);
        assertThat(invalid.effectiveInitialDelayMs()).as("负数延迟回落缺省").isEqualTo(60_000);
        assertThat(invalid.effectiveLeaseTtl()).isEqualTo(Duration.ofMinutes(5));
    }

    @Test
    @DisplayName("首次延迟允许 0（启动即扫）：只有负数才算非法")
    void zeroInitialDelayIsAllowed() {
        TradeScheduleProperties immediate = new TradeScheduleProperties(
                null, null, null, 0, null, null);

        assertThat(immediate.effectiveInitialDelayMs()).isZero();
    }
}