package com.msz.prod.infrastructure.idgen;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

/**
 * 发号告警钩子的级别映射（{@code IdGenAlert} 三档 → SLF4J 三档）。
 *
 * <p>这是告警的<b>唯一可观测出口</b>：级别映射错了，运维就看不出「已拒绝发号」还是
 * 「只是切号段提示」。因此断言的是实际写出的日志级别与文案，而不是「调用不抛异常」。</p>
 */
class Slf4jIdGenAlertTest {

    private final Slf4jIdGenAlert alert = new Slf4jIdGenAlert();

    private Logger logger;

    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void setUp() {
        logger = (Logger) LoggerFactory.getLogger(Slf4jIdGenAlert.class);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        logger.setLevel(Level.INFO);
    }

    @Test
    @DisplayName("P0（level<=0）→ ERROR：拒绝发号属于最高级别告警")
    void p0IsError() {
        alert.alert(0, "时钟回拨超过阈值");
        alert.alert(-1, "workerId 冲突");

        assertThat(appender.list).hasSize(2);
        assertThat(appender.list).allSatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.ERROR);
            assertThat(event.getFormattedMessage()).contains("发号 P0 告警");
        });
        assertThat(appender.list.get(0).getFormattedMessage()).contains("时钟回拨超过阈值");
        logger.detachAppender(appender);
    }

    @Test
    @DisplayName("P1（level==1）→ WARN：需要关注但不阻断")
    void p1IsWarn() {
        alert.alert(1, "号段即将用尽");

        assertThat(appender.list).hasSize(1);
        assertThat(appender.list.get(0).getLevel()).isEqualTo(Level.WARN);
        assertThat(appender.list.get(0).getFormattedMessage())
                .contains("发号 P1 告警")
                .contains("号段即将用尽");
        logger.detachAppender(appender);
    }

    @Test
    @DisplayName("P2（level>=2）→ INFO：模式切换等提示，不当作故障")
    void p2AndAboveAreInfo() {
        alert.alert(2, "已切换到号段模式");
        alert.alert(9, "未知级别按 P2 处理");

        assertThat(appender.list).hasSize(2);
        assertThat(appender.list).allSatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.INFO);
            assertThat(event.getFormattedMessage()).contains("发号 P2 告警");
        });
        logger.detachAppender(appender);
    }
}