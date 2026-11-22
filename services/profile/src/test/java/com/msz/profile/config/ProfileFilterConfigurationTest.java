package com.msz.profile.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.profile.infrastructure.web.InternalTokenFilter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.web.servlet.FilterRegistrationBean;

/**
 * {@link ProfileFilterConfiguration} 的注册口径：只挂 {@code /profile/internal/*}、order 0、
 * {@code REQUEST} 派发；配置值由 {@code profile.internal-token} 绑定（任务 1.2 / 1.3）。
 *
 * <p>用 {@link ApplicationContextRunner} 只装本配置类，不连数据库 / Redis。</p>
 */
class ProfileFilterConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(ProfileFilterConfiguration.class)
            .withPropertyValues("profile.internal-token=test-internal-token");

    @Test
    @DisplayName("内部 Token 过滤器只注册到 /profile/internal/*，order 早于身份过滤器")
    void registersFilterOnInternalPrefixOnly() {
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            FilterRegistrationBean<?> registration = context.getBean(
                    "internalTokenFilterRegistration", FilterRegistrationBean.class);
            assertThat(registration.getUrlPatterns()).containsExactly("/profile/internal/*");
            assertThat(registration.getOrder()).isEqualTo(ProfileFilterConfiguration.INTERNAL_TOKEN_FILTER_ORDER);
            assertThat(registration.getOrder()).isLessThan(1);
            assertThat(context.getBean(InternalTokenFilter.class)).isNotNull();
        });
    }

    @Test
    @DisplayName("profile.* 配置绑定：internal-token 与 crypto-key 由环境变量注入")
    void bindsProfileProperties() {
        runner.withPropertyValues("profile.crypto-key=test-crypto-key").run(context -> {
            ProfileProperties properties = context.getBean(ProfileProperties.class);
            assertThat(properties.getInternalToken()).isEqualTo("test-internal-token");
            assertThat(properties.getCryptoKey()).isEqualTo("test-crypto-key");
        });
    }
}