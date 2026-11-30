package com.msz.trade.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import com.msz.trade.application.port.SplitCommand;
import com.msz.trade.application.port.SplitResult;
import com.msz.trade.testsupport.LogCapture;
import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 4.3 验收：分账桩（{@link NoopSplitPort}）。
 *
 * <p>覆盖：返回 {@code executed=false} + 原因含「分账未执行」；INFO 日志含「分账未执行」与
 * {@code P-30} 承接说明；桩自身记录抛异常时<b>不外溢</b>（try/catch 兜底，Ruling 2）；
 * 空命令也不抛异常。</p>
 */
class NoopSplitPortTest {

    private static final SplitCommand COMMAND =
            new SplitCommand("O-20261129-0001", new BigDecimal("2534.40"), new BigDecimal("25.60"));

    @Test
    @DisplayName("4.3 分账桩：executed=false、原因与 INFO 日志含「分账未执行」，并写明回补/退款由 P-30 承接")
    void returnsNotExecutedAndLogs() {
        try (LogCapture logs = new LogCapture(NoopSplitPort.class)) {
            SplitResult result = new NoopSplitPort().execute(COMMAND);

            assertThat(result.executed()).isFalse();
            assertThat(result.reason()).contains("分账未执行").contains("P-30");
            assertThat(logs.hasMessage(Level.INFO, "分账未执行"))
                    .as("桩必须记录「分账未执行」；实际日志：%s", logs.allMessages())
                    .isTrue();
            assertThat(logs.allMessages()).contains("P-30").contains("O-20261129-0001");
        }
    }

    @Test
    @DisplayName("4.3 分账桩：记录日志本身抛异常也不外溢，仍返回 executed=false（try/catch 兜底）")
    void swallowsExceptionFromOwnLogging() {
        NoopSplitPort failing = new NoopSplitPort() {
            @Override
            protected void record(SplitCommand cmd) {
                throw new IllegalStateException("模拟日志实现异常");
            }
        };

        try (LogCapture logs = new LogCapture(NoopSplitPort.class)) {
            SplitResult result = failing.execute(COMMAND);

            assertThat(result.executed()).isFalse();
            assertThat(result.reason()).contains("分账未执行");
            assertThat(logs.hasMessage(Level.ERROR, "分账桩记录日志失败"))
                    .as("异常必须被吞掉并记 ERROR；实际日志：%s", logs.allMessages())
                    .isTrue();
        }
    }

    @Test
    @DisplayName("4.3 分账桩：空命令不抛异常（永不阻断验收主流程）")
    void toleratesNullCommand() {
        SplitResult result = new NoopSplitPort().execute(null);

        assertThat(result.executed()).isFalse();
        assertThat(result.reason()).contains("分账未执行");
    }
}
