package com.msz.trade.config;

import com.msz.trade.infrastructure.auth.TrustedHeaderAuthFilter;
import jakarta.servlet.DispatcherType;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * TRADE Web 横切装配（design D12 / Ruling 7）：只把 {@link TrustedHeaderAuthFilter} 注册到
 * {@code /trade/*}，<b>不</b>改 {@code HealthController} 与 {@code GlobalExceptionHandler} 的既有语义。
 *
 * <p><b>覆盖范围</b>：{@code /trade/*}（网关转发后的服务内形态）。{@code /health}、{@code /trade/internal/**}
 * 不经过本过滤器——前者是探活、后者由内部 Token 守卫（7.2 组）。
 * 未携带 {@code X-User-Id} 的 {@code /trade/**} 请求在进入 controller 之前即 {@code 401 + 2001}，
 * 因此不触库、不产生任何写入（fail-closed）。</p>
 *
 * <p><b>DispatcherType.REQUEST</b>：显式声明为 {@code REQUEST}，避免 {@code ERROR}/{@code FORWARD}
 * 派发重入一次身份校验（与 acc / cred 的过滤器注册同口径）。</p>
 */
@Configuration(proxyBeanMethods = false)
public class TradeWebConfiguration {

    /** 身份过滤器 order：早于任何业务过滤器，缺身份不进入下游链路。 */
    static final int AUTH_FILTER_ORDER = 0;

    /** 受保护路径（服务内形态；网关对外是 {@code /api/v1/trade/**}）。 */
    private static final String[] PROTECTED_PATH_PATTERNS = {"/trade/*"};

    @Bean
    public FilterRegistrationBean<TrustedHeaderAuthFilter> trustedHeaderAuthFilterRegistration() {
        FilterRegistrationBean<TrustedHeaderAuthFilter> registration =
                new FilterRegistrationBean<>(new TrustedHeaderAuthFilter());
        registration.addUrlPatterns(PROTECTED_PATH_PATTERNS);
        registration.setDispatcherTypes(DispatcherType.REQUEST);
        registration.setOrder(AUTH_FILTER_ORDER);
        return registration;
    }
}