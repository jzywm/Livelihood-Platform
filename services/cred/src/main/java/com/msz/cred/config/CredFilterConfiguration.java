package com.msz.cred.config;

import com.msz.cred.infrastructure.web.InternalTokenFilter;
import jakarta.servlet.DispatcherType;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 内部端点过滤器装配（design D6）：把既有 {@link InternalTokenFilter} 只挂到两个服务端间端点
 * {@code /cred/score/events} 与 {@code /cred/score/supplier}。
 *
 * <p><b>为什么独立配置</b>：两条内部接口的调用方（EMP / TRADE / TICKET / AICORE / TRACE）没有
 * {@code X-User-*} 身份头，与前端接口必须分离鉴权；本类只做注册，不改过滤器实现。</p>
 *
 * <p><b>order</b>：{@value #INTERNAL_TOKEN_FILTER_ORDER}，早于 {@code DevAuthConfiguration} 注册的
 * 身份过滤器（order 1）——内部 Token 先判，缺 Token 的请求不会进入身份判定，也不会进入下游链路。</p>
 *
 * <p><b>不触库</b>：校验失败时过滤器直接写 401 + 2001 并返回，不调用下游 {@code FilterChain}
 * （即不进入 Controller → application → repository），因此缺失/不匹配 Token 的请求不产生任何
 * {@code credit_score} 写入。响应体口径与身份过滤器一致，均由 {@code ErrorResponse} 统一信封产出。</p>
 *
 * <p><b>DispatcherType.REQUEST</b>：显式为 {@code REQUEST}。不声明时 Spring Boot 对
 * {@code OncePerRequestFilter} 走「全部派发类型」启发式，{@code FORWARD}/{@code ERROR}/{@code ASYNC}
 * 派发会重入一次 Token 校验（与 acc 两个请求级过滤器同口径，见 {@code AccConfiguration}）。</p>
 */
@Configuration(proxyBeanMethods = false)
public class CredFilterConfiguration {

    /** 内部 Token 过滤器的注册 order：必须小于身份过滤器（{@code DevAuthConfiguration} 的 order 1）。 */
    public static final int INTERNAL_TOKEN_FILTER_ORDER = 0;

    /** 只覆盖两个服务端间端点，不扩散到 {@code /cred/*} 的其他前端接口。 */
    private static final String[] INTERNAL_PATH_PATTERNS = {
            "/cred/score/events",
            "/cred/score/supplier"
    };

    @Bean
    public InternalTokenFilter internalTokenFilter(CredProperties properties) {
        return new InternalTokenFilter(properties.getInternalToken());
    }

    /**
     * 注册内部 Token 过滤器：两条路径、{@code REQUEST} 派发、order 早于身份过滤器。
     *
     * <p>期望值取 {@code cred.internal-token}（env {@code CRED_INTERNAL_TOKEN}）；未配置时过滤器
     * fail-closed（一律 401），不会退化成放行。</p>
     */
    @Bean
    public FilterRegistrationBean<InternalTokenFilter> internalTokenFilterRegistration(
            InternalTokenFilter filter) {
        FilterRegistrationBean<InternalTokenFilter> registration = new FilterRegistrationBean<>(filter);
        registration.addUrlPatterns(INTERNAL_PATH_PATTERNS);
        registration.setDispatcherTypes(DispatcherType.REQUEST);
        registration.setOrder(INTERNAL_TOKEN_FILTER_ORDER);
        return registration;
    }
}