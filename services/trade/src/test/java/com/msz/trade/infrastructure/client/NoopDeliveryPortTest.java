package com.msz.trade.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryResult;
import com.msz.trade.testsupport.LogCapture;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 4.3 验收：建配送单桩（{@link NoopDeliveryPort}）。
 *
 * <p>覆盖：返回 {@code created=false} + 原因含「配送单未建」；INFO 日志含「配送单未建」、
 * {@code P-34} 契约缺口与 {@code P-30} 承接说明；桩自身记录抛异常时<b>不外溢</b>（Ruling 2）；
 * 空命令也不抛异常。</p>
 */
class NoopDeliveryPortTest {

    private static final DeliveryCommand COMMAND =
            new DeliveryCommand("O-20261129-0001", "item_20260901001", 20);

    @Test
    @DisplayName("4.3 配送桩：created=false、原因与 INFO 日志含「配送单未建」，并写明 P-34 缺口与 P-30 承接")
    void returnsNotCreatedAndLogs() {
        try (LogCapture logs = new LogCapture(NoopDeliveryPort.class)) {
            DeliveryResult result = new NoopDeliveryPort().createForOrder(COMMAND);

            assertThat(result.created()).isFalse();
            assertThat(result.reason()).contains("配送单未建").contains("P-34").contains("P-30");
            assertThat(logs.hasMessage(Level.INFO, "配送单未建"))
                    .as("桩必须记录「配送单未建」；实际日志：%s", logs.allMessages())
                    .isTrue();
            assertThat(logs.allMessages()).contains("P-30").contains("O-20261129-0001");
        }
    }

    @Test
    @DisplayName("4.3 配送桩：记录日志本身抛异常也不外溢，仍返回 created=false（try/catch 兜底）")
    void swallowsExceptionFromOwnLogging() {
        NoopDeliveryPort failing = new NoopDeliveryPort() {
            @Override
            protected void record(DeliveryCommand cmd) {
                throw new IllegalStateException("模拟日志实现异常");
            }
        };

        try (LogCapture logs = new LogCapture(NoopDeliveryPort.class)) {
            DeliveryResult result = failing.createForOrder(COMMAND);

            assertThat(result.created()).isFalse();
            assertThat(result.reason()).contains("配送单未建");
            assertThat(logs.hasMessage(Level.ERROR, "配送桩记录日志失败"))
                    .as("异常必须被吞掉并记 ERROR；实际日志：%s", logs.allMessages())
                    .isTrue();
        }
    }

    @Test
    @DisplayName("4.3 配送桩：空命令不抛异常（永不阻断下单主流程）")
    void toleratesNullCommand() {
        DeliveryResult result = new NoopDeliveryPort().createForOrder(null);

        assertThat(result.created()).isFalse();
        assertThat(result.reason()).contains("配送单未建");
    }
}
