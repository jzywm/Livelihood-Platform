package com.msz.acc.config;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.msz.acc.infrastructure.auth.DemoLoginGuard;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mock.env.MockEnvironment;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 演示登录开关启动守卫（PRD 34 R1 / AC-17）：默认关、生产标识开启 fail-fast、缺固定口令/白名单 fail-fast、
 * 非生产开启恰一条 WARN，并覆盖真实 {@link AccConfiguration#demoLoginGuard} 装配路径。
 */
class DemoLoginGuardTest {

    private static final Logger log = LoggerFactory.getLogger(DemoLoginGuardTest.class);

    private static AccProperties.DemoLogin enabled() {
        AccProperties.DemoLogin config = new AccProperties.DemoLogin();
        config.setEnabled(true);
        config.setCode("fixture-demo-code");
        config.setMobiles("13800000001, 13800000002");
        return config;
    }

    @Test
    @DisplayName("默认关：enabled 缺省 false，守卫无动作（即使 profile=prod 也不失败）")
    void defaultOff() {
        AccProperties properties = new AccProperties();
        assertThat(properties.getDemoLogin().isEnabled()).isFalse();
        assertThat(properties.getDemoLogin().getCode()).isEmpty();
        assertThat(properties.getDemoLogin().allowedMobiles()).isEmpty();

        assertThatCode(() -> new DemoLoginGuard(new AccProperties().getDemoLogin(), log).enforce(List.of()))
                .doesNotThrowAnyException();
        assertThatCode(() -> new DemoLoginGuard(new AccProperties().getDemoLogin(), log)
                .enforce(List.of("prod"))).doesNotThrowAnyException();
        assertThatCode(() -> new AccConfiguration().demoLoginGuard(new AccProperties(), new MockEnvironment()))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("生产标识（prod 前缀）+ 开启 → 启动 fail-fast")
    void productionWithDemoLoginFailsFast() {
        for (String profile : List.of("prod", "PROD", "production", "prod-cn", " Prod-CN ")) {
            MockEnvironment environment = new MockEnvironment();
            environment.setActiveProfiles(profile);
            AccProperties properties = new AccProperties();
            properties.getDemoLogin().setEnabled(true);
            properties.getDemoLogin().setCode("fixture-demo-code");
            properties.getDemoLogin().setMobiles("13800000001");

            assertThatThrownBy(() -> new AccConfiguration().demoLoginGuard(properties, environment))
                    .as("profile=%s 必须按生产拦截", profile)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining(DemoLoginGuard.PROPERTY)
                    .hasMessageContaining("prod");
        }
    }

    @Test
    @DisplayName("开启但缺固定口令或号码白名单 → 启动 fail-fast（不允许放行任意号码）")
    void enabledWithoutCodeOrMobilesFailsFast() {
        AccProperties.DemoLogin noCode = enabled();
        noCode.setCode(" ");
        assertThatThrownBy(() -> new DemoLoginGuard(noCode, log).enforce(List.of("dev")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining(DemoLoginGuard.PROPERTY)
                .hasMessageContaining("code");

        AccProperties.DemoLogin noMobiles = enabled();
        noMobiles.setMobiles(" , ");
        assertThatThrownBy(() -> new DemoLoginGuard(noMobiles, log).enforce(List.of("dev")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining(DemoLoginGuard.PROPERTY)
                .hasMessageContaining("mobiles");
    }

    @Test
    @DisplayName("非生产开启 → 恰一条 WARN，不输出口令/号码清单")
    void enabledEmitsSingleWarn() {
        for (List<String> profiles : List.of(List.<String>of(), List.of("dev"), List.of("stub"), List.of("test"))) {
            ch.qos.logback.classic.Logger logbackLogger =
                    (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(DemoLoginGuardTest.class);
            ListAppender<ILoggingEvent> appender = new ListAppender<>();
            appender.start();
            logbackLogger.addAppender(appender);
            try {
                new DemoLoginGuard(enabled(), log).enforce(profiles);
            } finally {
                logbackLogger.detachAppender(appender);
            }
            List<ILoggingEvent> events = List.copyOf(appender.list);
            assertThat(events).as("profiles=%s 应恰一条 WARN", profiles).hasSize(1);
            ILoggingEvent event = events.get(0);
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage())
                    .contains(DemoLoginGuard.PROPERTY)
                    .contains("演示/联调")
                    .doesNotContain("fixture-demo-code")
                    .doesNotContain("13800000001")
                    .doesNotContain("13800000002");
        }
    }

    @Test
    @DisplayName("allowedMobiles：去空白、忽略空项、去重且不可变")
    void allowedMobilesParsing() {
        AccProperties.DemoLogin config = new AccProperties.DemoLogin();
        config.setMobiles(" 13800000001, ,13800000002,13800000001 ");
        assertThat(config.allowedMobiles()).containsExactly("13800000001", "13800000002");
        assertThatThrownBy(() -> config.allowedMobiles().add("13800000003"))
                .isInstanceOf(UnsupportedOperationException.class);

        config.setMobiles(null);
        assertThat(config.allowedMobiles()).isEqualTo(Set.of());
    }
}
