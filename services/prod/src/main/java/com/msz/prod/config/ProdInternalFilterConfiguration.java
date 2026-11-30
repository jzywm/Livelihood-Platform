package com.msz.prod.config;

import com.msz.prod.infrastructure.web.InternalTokenFilter;
import jakarta.servlet.DispatcherType;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 内部端点过滤器装配（本变更 8.1；范式与 {@code services/profile} 的
 * {@code ProfileFilterConfiguration} 同款）：把 {@link InternalTokenFilter} 只挂到
 * {@code /prod/internal/*}。
 *
 * <p><b>为什么独立配置</b>：服务端间调用方（TRADE 核销秒杀凭证）没有前端身份头，与前端接口必须
 * 分离鉴权；本类只做注册，不改过滤器实现（07 号 G-15：{@code config/} 下只放装配 Bean）。</p>
 *
 * <p><b>order</b>：{@value #INTERNAL_TOKEN_FILTER_ORDER}，早于其余过滤器——内部 Token 先判，
 * 缺 Token 的请求不会进入下游链路，也就碰不到 Redis。</p>
 *
 * <p><b>DispatcherType.REQUEST</b>：显式为 {@code REQUEST}，避免 {@code FORWARD}/{@code ERROR}/
 * {@code ASYNC} 派发重入 Token 校验（与 PROFILE / CRED 同口径）。</p>
 *
 * <p><b>fail-closed</b>：期望值取 {@code prod.internal-token}（环境变量 {@code PROD_INTERNAL_TOKEN}，
 * 变量名沿用 {@code {SVC}_INTERNAL_TOKEN} 惯例，同 E-35 {@code PROFILE_INTERNAL_TOKEN}）；
 * 未配置时过滤器一律 401，不放行。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ProdProperties.class)
public class ProdInternalFilterConfiguration {

    /** 内部 Token 过滤器的注册 order：必须小于后续身份过滤器（本服务当前无身份过滤器，取 0）。 */
    public static final int INTERNAL_TOKEN_FILTER_ORDER = 0;

    /** 只覆盖 {@code /prod/internal/**}（servlet 前缀映射），不扩散到 {@code /prod/*} 的前端接口。 */
    private static final String INTERNAL_PATH_PATTERN = "/prod/internal/*";

    /**
     * @param properties 本服务配置载体（{@code prod.internal-token}）
     * @return 内部 Token 过滤器（未配置 Token 时其内部按空串处理 → 全部 401）
     */
    @Bean
    public InternalTokenFilter internalTokenFilter(ProdProperties properties) {
        return new InternalTokenFilter(properties.getInternalToken());
    }

    /**
     * @param filter 上面的过滤器实例
     * @return 只注册到 {@code /prod/internal/*} 的注册项
     */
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