package com.msz.profile.config;

import com.msz.profile.application.port.HabitSummaryPort;
import com.msz.profile.infrastructure.client.AicoreHabitClient;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/**
 * AICORE 习惯计算出向客户端装配（任务 3.1；design D3：PROFILE → AICORE 无状态计算）。
 *
 * <p><b>配置口径（全部走环境变量，仓库内不落真实值）</b></p>
 * <ul>
 *   <li>{@code PROFILE_AICORE_BASE_URL}：AICORE 服务基址，缺省 {@code http://localhost:8083}
 *       （AICORE 端口 8083 见 {@code docs/联调口径/env.md} 的端口表，与 {@code GATEWAY_AICORE_URI} 一致）；</li>
 *   <li>{@code PROFILE_INTERNAL_TOKEN}：内部 Token（已有变量，{@code profile.internal-token} 同源）；
 *       发往 AICORE 的头 {@code X-Internal-Token}；未配置时不发该头，AICORE 回 401，本项目按
 *       「响应不合法」记失败（不会静默放行）；</li>
 *   <li>{@code PROFILE_AICORE_READ_TIMEOUT_MS}：读 / 连接超时，缺省 {@value #DEFAULT_TIMEOUT_MS} ms
 *       （对齐 {@code docs/联调口径/env.md} E-21 的 AICORE 服务间同步读档 3000ms）。</li>
 * </ul>
 *
 * <p><b>为什么 Bean 类型是端口而不是 {@code RestClient}</b>：通用客户端声明成具体类型会被其它客户端
 * 误用同一 base URL / Token（与 {@code ProfileCredClientConfiguration} 同口径）；这里只暴露
 * {@link HabitSummaryPort}。</p>
 */
@Configuration(proxyBeanMethods = false)
public class ProfileAicoreClientConfiguration {

    /** AICORE base URL 的环境变量名（联调口径待登记，见交付说明）。 */
    public static final String BASE_URL_PROPERTY = "${PROFILE_AICORE_BASE_URL:http://localhost:8083}";

    /** 内部 Token 环境变量名（已有变量，E-35）。 */
    public static final String INTERNAL_TOKEN_PROPERTY = "${PROFILE_INTERNAL_TOKEN:}";

    /** 读 / 连接超时（毫秒）的环境变量名。 */
    public static final String READ_TIMEOUT_PROPERTY = "${PROFILE_AICORE_READ_TIMEOUT_MS:3000}";

    /** 读 / 连接超时缺省值（毫秒）：AICORE 是同步计算调用，取 E-21 的 3000ms 档。 */
    public static final int DEFAULT_TIMEOUT_MS = 3000;

    @Bean
    public HabitSummaryPort habitSummaryPort(
            @Value(BASE_URL_PROPERTY) String baseUrl,
            @Value(INTERNAL_TOKEN_PROPERTY) String internalToken,
            @Value(READ_TIMEOUT_PROPERTY) int readTimeoutMs) {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(readTimeoutMs);
        requestFactory.setReadTimeout(readTimeoutMs);
        RestClient restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .build();
        return new AicoreHabitClient(restClient, internalToken);
    }
}