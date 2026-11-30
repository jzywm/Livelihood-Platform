package com.msz.trade.infrastructure.client;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.stubFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.SeckillVoucherCommand;
import com.msz.trade.application.port.SeckillVoucherResult;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.testsupport.HttpTestClients;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

/**
 * 任务 8.2 验收：秒杀凭证核销客户端（{@link SeckillVoucherClient}），programmatic WireMock。
 *
 * <p><b>覆盖口径</b>（Ruling 5 / C-18）：成功解析 {@code actId/itemId/quantity} + 内部 Token 头；
 * 业务性失败（404 / 422、信封 3007）→ {@code 3007}；依赖失败（401 / 5xx / 读超时）→ {@code 5002}
 * （fail-closed，不把未核销当已核销）；空凭证直接 3007 且不发请求。</p>
 */
class SeckillVoucherClientTest {

    private static final String TOKEN = "test-internal-token";

    private static final String VOUCHER = "skv_8f7e6d5c4b3a";

    private static final String PATH = "/prod/internal/seckill/vouchers/" + VOUCHER + "/consume";

    private WireMockServer server;

    @BeforeEach
    void setUp() {
        server = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        server.start();
    }

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop();
        }
    }

    @Test
    @DisplayName("8.2 核销成功：200 + data.actId/itemId/quantity 原样解析，带 X-Internal-Token")
    void consumesVoucherAndParsesResult() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(200,
                "{\"code\":0,\"message\":\"OK\",\"data\":{\"actId\":\"act_20261111\","
                        + "\"itemId\":\"item_20260901001\",\"quantity\":2}}")));

        SeckillVoucherResult result = client(2000).consume(new SeckillVoucherCommand(VOUCHER));

        assertThat(result.actId()).isEqualTo("act_20261111");
        assertThat(result.itemId()).isEqualTo("item_20260901001");
        assertThat(result.quantity()).isEqualTo(2);
        server.verify(postRequestedFor(urlEqualTo(PATH))
                .withHeader("X-Internal-Token", equalTo(TOKEN))
                .withHeader("Content-Type", equalTo(MediaType.APPLICATION_JSON_VALUE)));
    }

    @Test
    @DisplayName("8.2 凭证不存在 / 已核销（PROD 422 + 3007）→ 422 + 3007")
    void mapsUnprocessableEntityTo3007() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(422,
                "{\"code\":3007,\"message\":\"状态不允许该操作\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
    }

    @Test
    @DisplayName("8.2 凭证不存在（PROD 404）→ 422 + 3007（不存在即视为过期/已用）")
    void mapsNotFoundTo3007() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(404,
                "{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
    }

    @Test
    @DisplayName("8.2 信封 200 但业务码 3007 → 3007（PROD 既有映射，不新增错误码）")
    void mapsEnvelope3007To3007() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(200,
                "{\"code\":3007,\"message\":\"状态不允许该操作\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
    }

    @Test
    @DisplayName("8.2 内部凭据错（PROD 401）→ 504 + 5002（部署问题，不伪装成凭证无效）")
    void mapsUnauthorizedTo5002() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(401,
                "{\"code\":2001,\"message\":\"未登录 / Token 失效\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
    }

    @Test
    @DisplayName("8.2 PROD 5xx → 504 + 5002（fail-closed，不降级为核销成功）")
    void mapsServerErrorTo5002() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(500,
                "{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));

        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
    }

    @Test
    @DisplayName("8.2 读超时（200ms 超时 vs 1.5s 延迟）→ 504 + 5002，且不等满延迟")
    void mapsReadTimeoutTo5002() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(200,
                "{\"code\":0,\"message\":\"OK\",\"data\":{\"actId\":\"act\",\"itemId\":\"item\","
                        + "\"quantity\":1}}").withFixedDelay(1500)));

        long startedAt = System.nanoTime();
        assertThatThrownBy(() -> client(200).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
        assertThat((System.nanoTime() - startedAt) / 1_000_000L)
                .as("读超时应按 200ms 档触发").isLessThan(1200);
    }

    @Test
    @DisplayName("8.2 响应缺 itemId（不可信）→ 504 + 5002，不能当成核销成功")
    void rejectsUntrustedResponseWithoutItemId() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(200,
                "{\"code\":0,\"message\":\"OK\",\"data\":{\"actId\":\"act\",\"quantity\":1}}")));

        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand(VOUCHER)))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
    }

    @Test
    @DisplayName("8.2 空凭证 → 422 + 3007，且不发任何 HTTP 请求")
    void blankVoucherIsRejectedWithoutRequest() {
        assertThatThrownBy(() -> client(2000).consume(new SeckillVoucherCommand("  ")))
                .isInstanceOf(TradeBusinessException.class)
                .satisfies(e -> assertThat(((TradeBusinessException) e).code())
                        .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));
        server.verify(0, postRequestedFor(urlEqualTo(PATH)));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private SeckillVoucherClient client(int readTimeoutMs) {
        return new SeckillVoucherClient(
                HttpTestClients.restClient(server.baseUrl(), 300, readTimeoutMs), TOKEN);
    }

    private static ResponseDefinitionBuilder json(int status, String body) {
        return aResponse()
                .withStatus(status)
                .withHeader("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .withBody(body);
    }
}