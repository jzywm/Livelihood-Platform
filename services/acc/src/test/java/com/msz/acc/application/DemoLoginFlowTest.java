package com.msz.acc.application;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.msz.acc.config.AccProperties;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.auth.AuthException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 演示登录业务编排（PRD 34 R1 / AC-02 / AC-17）：关闭隐藏入口、固定口令 + 号码白名单校验、
 * 失败不写审计、成功写 {@code demo_login} 审计（账号/时间/来源，不含口令与完整号码）。
 */
class DemoLoginFlowTest {

    private static final String MOBILE = "13800000001";
    private static final String CODE = "fixture-demo-code";
    private static final Instant NOW = Instant.parse("2026-12-17T13:40:00Z");

    private DemoLoginOperations sessionFlow;
    private AccProperties properties;
    private DemoLoginFlow flow;
    private Logger logger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void setUp() {
        sessionFlow = mock(DemoLoginOperations.class);
        properties = new AccProperties();
        properties.getDemoLogin().setEnabled(true);
        properties.getDemoLogin().setCode(CODE);
        properties.getDemoLogin().setMobiles("13800000001, 13800000002");
        logger = (Logger) LoggerFactory.getLogger("acc.demo.audit.fixture." + System.nanoTime());
        logger.setLevel(Level.INFO);
        logger.setAdditive(false);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        flow = new DemoLoginFlow(sessionFlow, properties, Clock.fixed(NOW, ZoneOffset.UTC), logger);
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(appender);
    }

    private List<String> auditMessages() {
        return appender.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
    }

    private SessionFlow.LoginOutcome outcome() {
        return new SessionFlow.LoginOutcome(1001L, "CONSUMER", false, "fam_fixture", "access", "refresh");
    }

    @Test
    @DisplayName("默认关闭：抛 3006（映射 404），不触达会话签发、不写审计")
    void disabledHidesEntry() {
        flow = new DemoLoginFlow(sessionFlow, new AccProperties(), Clock.fixed(NOW, ZoneOffset.UTC), logger);

        assertThatThrownBy(() -> flow.login(MOBILE, CODE, "127.0.0.1"))
                .isInstanceOf(AccBusinessException.class)
                .extracting(e -> ((AccBusinessException) e).code())
                .isEqualTo(3006);
        verifyNoInteractions(sessionFlow);
        assertThat(auditMessages()).isEmpty();
    }

    @Test
    @DisplayName("开启但配置不完整（缺口令/白名单）→ 按关闭处理（3006），不放行")
    void incompleteConfigFailsClosed() {
        AccProperties noCode = new AccProperties();
        noCode.getDemoLogin().setEnabled(true);
        noCode.getDemoLogin().setMobiles(MOBILE);
        assertThatThrownBy(() -> new DemoLoginFlow(sessionFlow, noCode, Clock.fixed(NOW, ZoneOffset.UTC), logger)
                .login(MOBILE, CODE, "127.0.0.1")).isInstanceOf(AccBusinessException.class);

        AccProperties noMobiles = new AccProperties();
        noMobiles.getDemoLogin().setEnabled(true);
        noMobiles.getDemoLogin().setCode(CODE);
        assertThatThrownBy(() -> new DemoLoginFlow(sessionFlow, noMobiles, Clock.fixed(NOW, ZoneOffset.UTC), logger)
                .login(MOBILE, CODE, "127.0.0.1")).isInstanceOf(AccBusinessException.class);

        verifyNoInteractions(sessionFlow);
        assertThat(auditMessages()).isEmpty();
    }

    @Test
    @DisplayName("未登记号码 / 错误口令 / 空口令 / 空号码 → 一律 401，不触达签发、不写审计")
    void invalidCredentialsRejectedUniformly() {
        for (String mobile : new String[]{null, "13899999999", "13800000001"}) {
            String code = "13800000001".equals(mobile) ? "wrong-code" : CODE;
            assertThatThrownBy(() -> flow.login(mobile, code, "127.0.0.1"))
                    .isInstanceOf(AuthException.class);
        }
        assertThatThrownBy(() -> flow.login(MOBILE, null, "127.0.0.1")).isInstanceOf(AuthException.class);
        assertThatThrownBy(() -> flow.login(MOBILE, "", "127.0.0.1")).isInstanceOf(AuthException.class);
        assertThatThrownBy(() -> flow.login(null, CODE, "127.0.0.1")).isInstanceOf(AuthException.class);

        verifyNoInteractions(sessionFlow);
        assertThat(auditMessages()).isEmpty();
    }

    @Test
    @DisplayName("成功：复用会话签发，写 demo_login 审计（账号标识/时间/脱敏号码/来源），不含口令与完整号码")
    void successWritesSanitizedAudit() {
        when(sessionFlow.demoLogin(MOBILE)).thenReturn(outcome());

        SessionFlow.LoginOutcome result = flow.login(MOBILE, CODE, "203.0.113.9");

        assertThat(result.accountId()).isEqualTo(1001L);
        verify(sessionFlow).demoLogin(MOBILE);
        String message = auditMessages().get(0);
        assertThat(message)
                .contains("event=demo_login")
                .contains("accountId=1001")
                .contains("mobile=138****0001")
                .contains("source=203.0.113.9")
                .contains("at=2026-12-17T13:40:00Z")
                .doesNotContain(CODE)
                .doesNotContain(MOBILE);
    }

    @Test
    @DisplayName("来源清洗：空值 → unknown；CR/LF 替换；超长截断 128")
    void sourceSanitization() {
        assertThat(DemoLoginFlow.sanitizeSource(null)).isEqualTo("unknown");
        assertThat(DemoLoginFlow.sanitizeSource("   ")).isEqualTo("unknown");
        assertThat(DemoLoginFlow.sanitizeSource("10.0.0.1\r\nFAKE")).isEqualTo("10.0.0.1__FAKE");
        String longSource = "s".repeat(200);
        assertThat(DemoLoginFlow.sanitizeSource(longSource)).hasSize(128);
    }

    @Test
    @DisplayName("号码脱敏：前 3 后 4，过短号码兜底 ***")
    void mobileMasking() {
        assertThat(DemoLoginFlow.maskMobile("13800000001")).isEqualTo("138****0001");
        assertThat(DemoLoginFlow.maskMobile(null)).isEqualTo("***");
        assertThat(DemoLoginFlow.maskMobile("123456")).isEqualTo("***");
    }
}
