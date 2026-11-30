package com.msz.trade.testsupport;

import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/**
 * 测试用 {@link RestClient} 工厂：base URL + 可控连接/读超时。
 *
 * <p>生产装配在 {@code config/TradeOutboundConfiguration}（连接 1000ms / 读 {@code trade.*.read-timeout-ms}）；
 * 用例里把读超时压到 200~300ms，配合 WireMock {@code withFixedDelay} 覆盖真实读超时，
 * 避免每条超时用例等满 2 秒。</p>
 */
public final class HttpTestClients {

    private HttpTestClients() {
    }

    /**
     * @param baseUrl        目标基址（WireMock 随机端口 / 不可达端口）
     * @param connectTimeout 连接超时毫秒
     * @param readTimeout    读超时毫秒
     * @return 绑定超时的客户端
     */
    public static RestClient restClient(String baseUrl, int connectTimeout, int readTimeout) {
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(connectTimeout);
        requestFactory.setReadTimeout(readTimeout);
        return RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .build();
    }
}
