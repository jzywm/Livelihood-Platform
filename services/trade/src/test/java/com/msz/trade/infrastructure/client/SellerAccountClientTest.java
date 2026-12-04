package com.msz.trade.infrastructure.client;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.testsupport.HttpTestClients;
import java.io.IOException;
import java.net.ServerSocket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.2 验收：卖家账户权威映射客户端（{@link SellerAccountClient}，design D5 / C-19）。
 *
 * <p><b>失败语义逐条对齐 Ruling D</b>：{@code 404 + 3006} / {@code status=DISABLED} /
 * {@code 5xx} / 读超时 / 响应不可解析（{@code accountId} 非十进制）一律 {@code 5002}（HTTP 504），
 * <b>没有</b>任何截尾数字或默认 {@code 0} 的兜底。命中 {@code ACTIVE} 时返回十进制账户号。</p>
 */
class SellerAccountClientTest {

    private static final String SUPPLIER_ID = "s_20260825001";

    private static final String ACCOUNT_PATH = "/prod/internal/suppliers/" + SUPPLIER_ID + "/account";

    private static final String INTERNAL_TOKEN = "test-internal-token";

    private WireMockServer server;

    private SellerAccountPort port;

    @BeforeEach
    void startServer() throws IOException {
        int freePort;
        try (ServerSocket socket = new ServerSocket(0)) {
            freePort = socket.getLocalPort();
        }
        server = new WireMockServer(WireMockConfiguration.options().port(freePort));
        server.start();
        port = new SellerAccountClient(
                HttpTestClients.restClient("http://127.0.0.1:" + freePort, 1000, 1000),
                INTERNAL_TOKEN);
    }

    @AfterEach
    void stopServer() {
        server.stop();
    }

    @Test
    @DisplayName("7.2 映射命中 ACTIVE → 返回十进制账户号，并带 X-Internal-Token（不是 Bearer）")
    void activeBindingReturnsAccountId() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                "{\"code\":0,\"message\":\"成功\",\"data\":{\"accountId\":\"100001\",\"status\":\"ACTIVE\"}}")));

        long accountId = port.resolveAccountId(SUPPLIER_ID);

        assertThat(accountId).isEqualTo(100001L);
        server.verify(getRequestedFor(urlEqualTo(ACCOUNT_PATH))
                .withHeader("X-Internal-Token", equalTo(INTERNAL_TOKEN)));
    }

    @Test
    @DisplayName("7.2 PROD 404 + 3006（未绑定）→ 504 + 5002")
    void unboundSupplierFailsClosedWith5002() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(aResponse()
                .withStatus(404)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}")));

        assertUnavailable();
    }

    @Test
    @DisplayName("7.2 200 + status=DISABLED（已解绑）→ 504 + 5002，不得继续下单")
    void disabledBindingFailsClosedWith5002() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                "{\"code\":0,\"message\":\"成功\",\"data\":{\"accountId\":\"100004\",\"status\":\"DISABLED\"}}")));

        assertUnavailable();
    }

    @Test
    @DisplayName("7.2 映射服务 5xx → 504 + 5002")
    void serverErrorFailsClosedWith5002() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(aResponse().withStatus(503)));

        assertUnavailable();
    }

    @Test
    @DisplayName("7.2 读超时 → 504 + 5002")
    void readTimeoutFailsClosedWith5002() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                        "{\"code\":0,\"data\":{\"accountId\":\"100001\",\"status\":\"ACTIVE\"}}")
                .withFixedDelay(3_000)));

        assertUnavailable();
    }

    @Test
    @DisplayName("7.2 200 但 status 字段缺失 → 504 + 5002（不得把缺状态当作 ACTIVE）")
    void missingStatusFailsClosedWith5002() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                "{\"code\":0,\"message\":\"成功\",\"data\":{\"accountId\":\"100001\"}}")));

        assertUnavailable();
    }

    @Test
    @DisplayName("7.2 响应不可解析（accountId 非十进制 / data 缺失 / 信封 code≠0）→ 504 + 5002")
    void unparseableResponseFailsClosedWith5002() {
        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                "{\"code\":0,\"data\":{\"accountId\":\"acc_9f8e7d6c5b4a\",\"status\":\"ACTIVE\"}}")));
        assertUnavailable();

        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                "{\"code\":0,\"data\":{\"status\":\"ACTIVE\"}}")));
        assertUnavailable();

        server.stubFor(get(urlEqualTo(ACCOUNT_PATH)).willReturn(okJson(
                "{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));
        assertUnavailable();
    }

    @Test
    @DisplayName("7.2 商品未给供应商号 → 504 + 5002（不发请求、不猜账户）")
    void blankSupplierIdFailsClosedWithoutRequest() {
        assertThatThrownBy(() -> port.resolveAccountId("  "))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
        server.verify(0, getRequestedFor(urlEqualTo(ACCOUNT_PATH)));
    }

    private void assertUnavailable() {
        assertThatThrownBy(() -> port.resolveAccountId(SUPPLIER_ID))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .as("映射不可用必须 5002（504），不得返回兜底账户号")
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
    }
}