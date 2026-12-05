package com.msz.acc.config;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.msz.acc.infrastructure.captcha.CaptchaTestModeGuard;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mock.env.MockEnvironment;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 人机验证测试模式启动守卫（任务 1.1，spec `acc-session`「人机验证测试可见性的受控开关」）：
 * 覆盖「默认关」「生产标识 + 开启 → 启动失败」「开启 → 一条 WARN」三个分支。
 *
 * <p>生产环境标识取 Spring profile {@code prod}；守卫作为 Bean 在上下文刷新期执行，
 * 抛 {@link IllegalStateException} 即启动失败。此处同时验证纯守卫与
 * {@link AccConfiguration#captchaTestModeGuard} 这条真实装配路径。</p>
 */
class CaptchaTestModeGuardTest {

    private static final Logger log = LoggerFactory.getLogger(CaptchaTestModeGuardTest.class);

    @Test
    @DisplayName("默认关：acc.captcha.test-mode 缺省 false，守卫无动作（即使 profile=prod 也不失败）")
    void defaultTestModeIsOff() {
        assertThat(new AccProperties().getCaptcha().isTestMode()).isFalse();

        assertThatCode(() -> new CaptchaTestModeGuard(false, log).enforce(List.of()))
                .doesNotThrowAnyException();
        assertThatCode(() -> new CaptchaTestModeGuard(false, log).enforce(List.of("prod")))
                .doesNotThrowAnyException();
        assertThatCode(() -> new AccConfiguration()
                .captchaTestModeGuard(new AccProperties(), new MockEnvironment()))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("生产标识（prod 前缀）+ 开启 → 启动 fail-fast（prod / production / prod-cn / 大小写）")
    void productionWithTestModeFailsFast() {
        for (String profile : List.of("prod", "PROD", "production", "prod-cn", " Prod-CN ")) {
            assertThatThrownBy(() -> new CaptchaTestModeGuard(true, log).enforce(List.of(profile)))
                    .as("profile=%s 必须按生产拦截", profile)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining(CaptchaTestModeGuard.PROPERTY)
                    .hasMessageContaining(CaptchaTestModeGuard.PRODUCTION_PROFILE);
        }
    }

    @Test
    @DisplayName("生产标识 + 开启：真实装配路径（AccConfiguration 守卫 Bean）同样启动失败")
    void configurationGuardBeanFailsFastInProduction() {
        for (String profile : List.of("prod", "production", "prod-cn")) {
            AccProperties properties = new AccProperties();
            properties.getCaptcha().setTestMode(true);
            MockEnvironment environment = new MockEnvironment();
            environment.setActiveProfiles(profile);

            assertThatThrownBy(() -> new AccConfiguration().captchaTestModeGuard(properties, environment))
                    .as("profile=%s 必须按生产拦截", profile)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining(CaptchaTestModeGuard.PROPERTY)
                    .hasMessageContaining(CaptchaTestModeGuard.PRODUCTION_PROFILE);
        }
    }

    @Test
    @DisplayName("开启（非生产：dev / stub / test 及无 profile）→ 恰一条 WARN，不启动失败")
    void enabledEmitsSingleWarn() {
        for (List<String> profiles : List.of(List.<String>of(), List.of("dev"), List.of("stub"), List.of("test"))) {
            List<ILoggingEvent> events = captureWarnings(profiles);
            assertThat(events).as("profiles=%s 应恰一条 WARN", profiles).hasSize(1);
            ILoggingEvent event = events.get(0);
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage())
                    .contains(CaptchaTestModeGuard.PROPERTY)
                    .contains("压测/联调");
        }
    }

    /** 在测试类 logger 上挂 ListAppender，捕获一次 enforce 产生的日志事件。 */
    private static List<ILoggingEvent> captureWarnings(List<String> profiles) {
        ch.qos.logback.classic.Logger logbackLogger =
                (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(CaptchaTestModeGuardTest.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logbackLogger.addAppender(appender);
        try {
            new CaptchaTestModeGuard(true, log).enforce(profiles);
        } finally {
            logbackLogger.detachAppender(appender);
        }
        return List.copyOf(appender.list);
    }
}