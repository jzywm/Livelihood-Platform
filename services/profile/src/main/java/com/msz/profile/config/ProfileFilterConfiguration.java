package com.msz.profile.config;

import com.msz.profile.infrastructure.web.InternalTokenFilter;
import jakarta.servlet.DispatcherType;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 内部端点过滤器装配（design D4）：把 {@link InternalTokenFilter} 只挂到
 * {@code /profile/internal/*}（覆盖 {@code /profile/internal/profile} 的 GET 与 POST）。
 *
 * <p><b>为什么独立配置</b>：服务端间调用方（ASSIST 等）没有前端身份头，与前端接口必须分离鉴权；
 * 本类只做注册，不改过滤器实现。</p>
 *
 * <p><b>order</b>：{@value #INTERNAL_TOKEN_FILTER_ORDER}，早于后续身份过滤器（order 1，与 CRED
 * {@code CredFilterConfiguration} 同口径）——内部 Token 先判，缺 Token 的请求不会进入身份判定，
 * 也不会进入下游链路。</p>
 *
 * <p><b>DispatcherType.REQUEST</b>：显式为 {@code REQUEST}，避免 {@code FORWARD}/{@code ERROR}/
 * {@code ASYNC} 派发重入 Token 校验（与 CRED 同口径）。</p>
 *
 * <p><b>fail-closed</b>：期望值取 {@code profile.internal-token}（env {@code PROFILE_INTERNAL_TOKEN}）；
 * 未配置时过滤器一律 401，不放行。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ProfileProperties.class)
public class ProfileFilterConfiguration {

    /** 内部 Token 过滤器的注册 order：必须小于身份过滤器（order 1）。 */
    public static final int INTERNAL_TOKEN_FILTER_ORDER = 0;

    /** 只覆盖 {@code /profile/internal/**}，不扩散到 {@code /profile/*} 的前端接口。 */
    private static final String INTERNAL_PATH_PATTERN = "/profile/internal/*";

    @Bean
    public InternalTokenFilter internalTokenFilter(ProfileProperties properties) {
        return new InternalTokenFilter(properties.getInternalToken());
    }

    @Bean
    public FilterRegistrationBean<InternalTokenFilter> internalTokenFilterRegistration(
            InternalTokenFilter filter) {
        FilterRegistrationBean<InternalTokenFilter> registration = new FilterRegistrationBean<>(filter);
        registration.addUrlPatterns(INTERNAL_PATH_PATTERN);
        registration.setDispatcherTypes(DispatcherType.REQUEST);
        registration.setOrder(INTERNAL_TOKEN_FILTER_ORDER);
        return registration;
    }
}