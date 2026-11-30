package com.msz.trade.infrastructure.client;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.stubFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import ch.qos.logback.classic.Level;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.msz.trade.application.port.ReviewScoreCommand;
import com.msz.trade.testsupport.HttpTestClients;
import com.msz.trade.testsupport.LogCapture;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.2 验收：CRED 评分事件客户端（{@link CredScoreClient}）。
 *
 * <p>覆盖：成功时报文六字段（{@code source=TRADE}、{@code bizId} 原样）与内部 Token 头；
 * CRED {@code 5xx} / 读超时都<b>不抛异常</b>（best-effort，design D11 / Ruling 2），
 * 且 WARN 日志含可辨识文本「CRED 评分事件上报失败」。</p>
 */
class CredScoreClientTest {

    private static final String TOKEN = "test-internal-token";

    private static final String PATH = "/cred/score/events";

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final ReviewScoreCommand COMMAND =
            new ReviewScoreCommand("acc_buyer_1", "PERSON", new BigDecimal("5"), "rev_20261129001");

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
    @DisplayName("5.2 CRED 200：POST /cred/score/events，source=TRADE、eventType=TRADE_REVIEW、bizId=reviewId 原样进请求体，"
            + "带 X-Internal-Token")
    void publishesScoreEventWithFixedSourceAndExactBizId() throws Exception {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(ok()));

        assertThatCode(() -> client(2000).publishReviewScore(COMMAND)).doesNotThrowAnyException();

        server.verify(postRequestedFor(urlEqualTo(PATH))
                .withHeader("X-Internal-Token", equalTo(TOKEN))
                .withRequestBody(matchingJsonPath("$.subjectId", equalTo("acc_buyer_1")))
                .withRequestBody(matchingJsonPath("$.subjectType", equalTo("PERSON")))
                .withRequestBody(matchingJsonPath("$.eventType", equalTo("TRADE_REVIEW")))
                .withRequestBody(matchingJsonPath("$.source", equalTo("TRADE")))
                .withRequestBody(matchingJsonPath("$.bizId", equalTo("rev_20261129001"))));

        JsonNode body = JSON.readTree(server.findAll(postRequestedFor(urlEqualTo(PATH))).get(0).getBodyAsString());
        assertThat(body.path("points").decimalValue())
                .as("points 是数值（CRED 契约 type: number），不是字符串")
                .isEqualByComparingTo(new BigDecimal("5"));
        List<String> fields = new ArrayList<>();
        body.fieldNames().forEachRemaining(fields::add);
        assertThat(fields)
                .as("报文只含 CRED 契约声明的六个字段（不多发字段）")
                .containsExactlyInAnyOrder("subjectId", "subjectType", "eventType", "points", "source", "bizId");
    }

    @Test
    @DisplayName("5.2 CRED 5xx：端口方法不抛异常（best-effort，不回滚互评），WARN 日志含「CRED 评分事件上报失败」与 bizId")
    void degradesWhenCredReturns5xx() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(aResponse()
                .withStatus(500)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));

        try (LogCapture logs = new LogCapture(CredScoreClient.class)) {
            assertThatCode(() -> client(2000).publishReviewScore(COMMAND)).doesNotThrowAnyException();

            assertThat(logs.hasMessage(Level.WARN, "CRED 评分事件上报失败"))
                    .as("失败必须记 WARN 且含可辨识文本；实际日志：%s", logs.allMessages())
                    .isTrue();
            assertThat(logs.allMessages()).contains("rev_20261129001").contains("TRADE");
        }
        server.verify(postRequestedFor(urlEqualTo(PATH)));
    }

    @Test
    @DisplayName("5.2 CRED 读超时（200ms 超时 vs 1.5s 延迟）：端口方法不抛异常，WARN 日志含上报失败")
    void degradesOnReadTimeout() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(ok().withFixedDelay(1500)));

        try (LogCapture logs = new LogCapture(CredScoreClient.class)) {
            long startedAt = System.nanoTime();
            assertThatCode(() -> client(200).publishReviewScore(COMMAND)).doesNotThrowAnyException();

            assertThat((System.nanoTime() - startedAt) / 1_000_000L)
                    .as("读超时应在 200ms 档触发，不等满 1.5s 的延迟响应")
                    .isLessThan(1200);
            assertThat(logs.hasMessage(Level.WARN, "CRED 评分事件上报失败"))
                    .as("超时也必须降级为 WARN；实际日志：%s", logs.allMessages())
                    .isTrue();
        }
    }

    @Test
    @DisplayName("5.2 CRED 连不上：端口方法不抛异常（best-effort）")
    void degradesOnConnectionFailure() throws Exception {
        String unreachable = "http://127.0.0.1:" + closedPort();
        CredScoreClient client = new CredScoreClient(HttpTestClients.restClient(unreachable, 300, 300), TOKEN);

        try (LogCapture logs = new LogCapture(CredScoreClient.class)) {
            assertThatCode(() -> client.publishReviewScore(COMMAND)).doesNotThrowAnyException();
            assertThat(logs.hasMessage(Level.WARN, "CRED 评分事件上报失败")).isTrue();
        }
    }

    @Test
    @DisplayName("5.2 命令缺必填字段：不发请求、只记 WARN，不拼必被 CRED 拒收的报文")
    void skipsIncompleteCommandWithoutRequest() {
        try (LogCapture logs = new LogCapture(CredScoreClient.class)) {
            assertThatCode(() -> client(2000).publishReviewScore(
                    new ReviewScoreCommand("acc_buyer_1", "PERSON", null, "rev_1"))).doesNotThrowAnyException();

            assertThat(logs.hasMessage(Level.WARN, "CRED 评分事件未上报")).isTrue();
        }
        assertThat(server.findAll(postRequestedFor(urlEqualTo(PATH)))).isEmpty();
    }

    @Test
    @DisplayName("5.2 未配置内部 Token 时不发 X-Internal-Token（E-44：空白视为未配置）")
    void omitsInternalTokenWhenBlank() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(ok()));

        new CredScoreClient(HttpTestClients.restClient(server.baseUrl(), 500, 2000), "  ")
                .publishReviewScore(COMMAND);

        server.verify(postRequestedFor(urlEqualTo(PATH)).withoutHeader("X-Internal-Token"));
    }

    private CredScoreClient client(int readTimeoutMs) {
        return new CredScoreClient(
                HttpTestClients.restClient(server.baseUrl(), 500, readTimeoutMs),
                TOKEN);
    }

    private static ResponseDefinitionBuilder ok() {
        return aResponse().withStatus(200)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":0,\"message\":\"成功\",\"data\":null}");
    }

    private static int closedPort() throws Exception {
        try (java.net.ServerSocket socket = new java.net.ServerSocket(0)) {
            return socket.getLocalPort();
        }
    }
}
