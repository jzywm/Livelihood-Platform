package com.msz.trade.infrastructure.client;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.stubFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.testsupport.HttpTestClients;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.ServerSocket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 任务 5.1 验收：PROD 商品读客户端（{@link ProdItemClient}）。
 *
 * <p>用 programmatic {@link WireMockServer}（Ruling 6，不依赖 Spring Cloud Contract）覆盖
 * 三种状态：{@code 200} 正常解析（price 为 {@link BigDecimal}）、{@code 404 → 3006}、
 * {@code 5xx → 5002}、读超时 {@code → 5002}、连接失败 {@code → 5002}（fail-closed，design D11）。</p>
 */
class ProdItemClientTest {

    private static final String ITEM_ID = "item_20260901001";

    private static final String ITEM_PATH = "/prod/items/" + ITEM_ID;

    /** PROD 契约真实形状：{@code data.item} + {@code data.supplierProfile}（price 是字符串小数）。 */
    private static final String DETAIL_JSON = """
            {
              "code": 0,
              "message": "成功",
              "data": {
                "item": {
                  "itemId": "item_20260901001",
                  "name": "小麦种子（50kg/袋）",
                  "category": "农资",
                  "price": "128.50",
                  "unit": "袋",
                  "spec": "50kg/袋",
                  "images": ["prod/item/1.jpg"],
                  "batchId": "b_20260901001",
                  "reportKeys": ["report/1.pdf"],
                  "creditScore": 92,
                  "supplierId": "s_20260825001",
                  "supplierName": "XX农资",
                  "status": "LISTED"
                },
                "supplierProfile": {
                  "supplierId": "s_20260825001",
                  "name": "XX农资",
                  "category": "农资",
                  "creditScore": 92,
                  "trusted": true,
                  "reviewRate": 0.96,
                  "redblackStatus": "RED",
                  "itemCount": 12
                }
              },
              "traceId": "trace-prod-1",
              "timestamp": "2026-11-29T10:00:00Z"
            }
            """;

    private WireMockServer server;

    @BeforeEach
    void setUp() {
        server = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        server.start();
    }

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
        if (server != null) {
            server.stop();
        }
    }

    @Test
    @DisplayName("5.1 PROD 200：解析 data.item（price 为 BigDecimal 起售价、supplierId→sellerId、category 供 PROFILE 用），"
            + "并透传 X-User-* 与 X-Request-Id、不带 X-Internal-Token")
    void parsesItemDetailOn200() {
        MockHttpServletRequest inbound = new MockHttpServletRequest();
        inbound.addHeader("X-User-Id", "20260825001");
        inbound.addHeader("X-User-Role", "CONSUMER");
        inbound.addHeader("X-Request-Id", "trace-prod-1");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(inbound));

        server.stubFor(get(urlEqualTo(ITEM_PATH)).willReturn(okJson(DETAIL_JSON)));

        ProdItemInfo info = client(2000).fetch(ITEM_ID);

        assertThat(info.itemId()).isEqualTo(ITEM_ID);
        assertThat(info.itemName()).isEqualTo("小麦种子（50kg/袋）");
        assertThat(info.price())
                .as("price 必须是 BigDecimal（字符串小数解析，不做 double 中转，design D13）")
                .isExactlyInstanceOf(BigDecimal.class)
                .isEqualByComparingTo(new BigDecimal("128.50"));
        assertThat(info.sellerId()).as("契约字段 supplierId → 端口字段 sellerId").isEqualTo("s_20260825001");
        assertThat(info.status()).isEqualTo("LISTED");
        assertThat(info.category()).as("PROFILE topicKey 的唯一来源").isEqualTo("农资");

        server.verify(getRequestedFor(urlEqualTo(ITEM_PATH))
                .withHeader("X-User-Id", equalTo("20260825001"))
                .withHeader("X-User-Role", equalTo("CONSUMER"))
                .withHeader("X-Request-Id", equalTo("trace-prod-1"))
                .withoutHeader("X-Internal-Token"));
    }

    @Test
    @DisplayName("5.1 PROD 200 且无调用上下文：不发任何身份头（没有上下文就不带，Ruling 5）")
    void omitsIdentityHeadersWithoutContext() {
        server.stubFor(get(urlEqualTo(ITEM_PATH)).willReturn(okJson(DETAIL_JSON)));

        assertThat(client(2000).fetch(ITEM_ID).itemId()).isEqualTo(ITEM_ID);

        server.verify(getRequestedFor(urlEqualTo(ITEM_PATH))
                .withoutHeader("X-User-Id")
                .withoutHeader("X-Internal-Token")
                .withoutHeader("X-Request-Id"));
    }

    @Test
    @DisplayName("5.1 PROD 404：商品不存在 → TradeBusinessException 3006（HTTP 404），fail-closed")
    void maps404ToObjectNotFound() {
        server.stubFor(get(urlEqualTo(ITEM_PATH)).willReturn(aResponse()
                .withStatus(404)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).fetch(ITEM_ID))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("5.1 PROD 500：依赖不可用 → TradeBusinessException 5002（HTTP 504），不返回半成品商品")
    void maps500ToDependencyTimeout() {
        server.stubFor(get(urlEqualTo(ITEM_PATH)).willReturn(aResponse()
                .withStatus(500)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).fetch(ITEM_ID))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
    }

    @Test
    @DisplayName("5.1 PROD 读超时（200ms 超时 vs 1.5s 延迟）→ TradeBusinessException 5002（HTTP 504）")
    void mapsReadTimeoutToDependencyTimeout() {
        server.stubFor(get(urlEqualTo(ITEM_PATH)).willReturn(okJson(DETAIL_JSON).withFixedDelay(1500)));

        long startedAt = System.nanoTime();
        assertThatThrownBy(() -> client(200).fetch(ITEM_ID))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
        assertThat(elapsedMs(startedAt))
                .as("读超时应在 200ms 档触发，不等满 1.5s 的延迟响应")
                .isLessThan(1200);
    }

    @Test
    @DisplayName("5.1 PROD 连不上（端口已关闭）→ TradeBusinessException 5002（HTTP 504），fail-closed")
    void mapsConnectionFailureToDependencyTimeout() throws IOException {
        String unreachable = "http://127.0.0.1:" + closedPort();
        ProdItemClient client = new ProdItemClient(HttpTestClients.restClient(unreachable, 300, 300));

        assertThatThrownBy(() -> client.fetch(ITEM_ID))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
    }

    @Test
    @DisplayName("5.1 PROD 200 但信封 code=3006（异常形态）：仍按 3006，不静默返回空对象")
    void mapsEnvelopeCode3006ToObjectNotFound() {
        server.stubFor(get(urlEqualTo(ITEM_PATH)).willReturn(okJson(
                "{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).fetch(ITEM_ID))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("5.1 空 itemId 不发请求，直接 3006（参数形态问题按对象不存在处理）")
    void rejectsBlankItemIdWithoutCallingProd() {
        assertThatThrownBy(() -> client(2000).fetch("  "))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
        assertThat(server.findAll(getRequestedFor(urlEqualTo(ITEM_PATH)))).isEmpty();
    }

    private ProdItemClient client(int readTimeoutMs) {
        return new ProdItemClient(HttpTestClients.restClient(server.baseUrl(), 500, readTimeoutMs));
    }

    private static long elapsedMs(long startedAtNanos) {
        return (System.nanoTime() - startedAtNanos) / 1_000_000L;
    }

    /** 拿一个当前空闲、随后立即关闭的端口，确保连接被拒（不依赖固定端口）。 */
    private static int closedPort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        }
    }
}
