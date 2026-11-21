package com.msz.cred.config;

import com.msz.cred.infrastructure.auth.TrustedHeaderAuthFilter;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

/**
 * 开发态鉴权装配：仅在 {@code dev} profile 注册 {@link TrustedHeaderAuthFilter}。
 *
 * <p>本地启动需设置 {@code SPRING_PROFILES_ACTIVE=dev}；生产 profile 下本配置不生效，
 * 身份头由网关 {@code JwtAuthFilter} 剥离并重新注入。</p>
 */
@Configuration(proxyBeanMethods = false)
@Profile("dev")
public class DevAuthConfiguration {

    @Bean
    public TrustedHeaderAuthFilter trustedHeaderAuthFilter() {
        return new TrustedHeaderAuthFilter();
    }

    @Bean
    public FilterRegistrationBean<TrustedHeaderAuthFilter> trustedHeaderAuthFilterRegistration(
            TrustedHeaderAuthFilter filter) {
        FilterRegistrationBean<TrustedHeaderAuthFilter> registration =
                new FilterRegistrationBean<>(filter);
        registration.addUrlPatterns("/cred/*");
        registration.setOrder(1);
        return registration;
    }
}