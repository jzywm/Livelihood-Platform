package com.msz.profile.config;

import com.msz.profile.application.port.CredProfilePort;
import com.msz.profile.infrastructure.client.CredProfileClient;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/**
 * CRED 出向客户端装配（任务 7.2，design D7）：只做 {@link CredProfilePort} 的 Bean 与配置绑定，
 * 不含业务判断。
 *
 * <p><b>配置口径（全部走环境变量，仓库内不落真实值）</b></p>
 * <ul>
 *   <li>{@code PROFILE_CRED_BASE_URL}：CRED 服务基址，缺省 {@code http://localhost:8085}
 *       （CRED 端口见 {@code docs/联调口径/env.md} E-09 / P-27）；</li>
 *   <li>{@code PROFILE_INTERNAL_TOKEN}：内部 Token（已有变量，{@code profile.internal-token} 同源），
 *       发往 CRED 的头 {@code X-Internal-Token}；未配置时不发该头，CRED 侧鉴权失败按依赖错误处理；</li>
 *   <li>读 / 连接超时固定 {@value #TIMEOUT_MS} ms（与 {@code docs/联调口径} E-21 的读超时口径一致），
 *       避免为同一语义再开一个环境变量。</li>
 * </ul>
 *
 * <p><b>为什么用 {@code RestClient}</b>：{@code spring-boot-starter-web} 已在依赖里，同步调用即可，
 * 不引入 WebClient / reactor；与 07 号分层一致（实现落 {@code infrastructure/client}，
 * 装配落 {@code config/}）。</p>
 *
 * <p><b>为什么不把 Bean 声明成 {@code RestClient}</b>：`RestClient` 是通用客户端，声明成具体类型会让
 * 其它客户端误用同一 base URL / Token；这里只暴露端口 {@link CredProfilePort}。</p>
 */
@Configuration(proxyBeanMethods = false)
public class ProfileCredClientConfiguration {

    /** CRED base URL 的环境变量名（父侧需在 {@code docs/联调口径/env.md} 登记）。 */
    public static final String BASE_URL_PROPERTY = "${PROFILE_CRED_BASE_URL:http://localhost:8085}";

    /** 内部 Token 的环境变量名（已有变量，E 编号见 8.4 登记）。 */
    public static final String INTERNAL_TOKEN_PROPERTY = "${PROFILE_INTERNAL_TOKEN:}";

    /** 连接与读取超时（毫秒）：CRED 不可用时尽快失败，由应用层映射 5002。 */
    public static final int TIMEOUT_MS = 2000;

    @Bean
    public CredProfilePort credProfilePort(
            @Value(BASE_URL_PROPERTY) String baseUrl,
            @Value(INTERNAL_TOKEN_PROPERTY) String internalToken) {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(TIMEOUT_MS);
        requestFactory.setReadTimeout(TIMEOUT_MS);
        RestClient restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .build();
        return new CredProfileClient(restClient, internalToken);
    }
}