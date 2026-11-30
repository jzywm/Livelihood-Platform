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
import com.msz.trade.application.port.ProfileEventCommand;
import com.msz.trade.testsupport.HttpTestClients;
import com.msz.trade.testsupport.LogCapture;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.3 验收：PROFILE 行为事件客户端（{@link ProfileEventClient}）。
 *
 * <p>覆盖：成功时六字段映射（{@code userId→accountId}、{@code bizId→eventId} <b>原样</b>、
 * {@code occurredAt→ts}）、只发契约声明的六个字段（{@code additionalProperties:false}）、
 * 内部 Token；PROFILE {@code 5xx} / 读超时都<b>不抛异常</b>（best-effort，design D11 / Ruling 2），
 * WARN 日志含可辨识文本「PROFILE 行为事件上报失败」。</p>
 */
class ProfileEventClientTest {

    private static final String TOKEN = "test-internal-token";

    private static final String PATH = "/profile/internal/events";

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String BIZ_ID = "O-20261129-0001";

    private static final ProfileEventCommand COMMAND = new ProfileEventCommand(
            "acc_buyer_1",
            "TRADE_ORDER_CREATED",
            BIZ_ID,
            Instant.parse("2026-11-29T10:00:00Z"),
            "CAT_FOOD_GRAIN",
            "item_20260901001");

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
    @DisplayName("5.3 PROFILE 200：事件六字段映射正确、bizId 原样进 eventId、带 X-Internal-Token")
    void publishesEventWithExactIdempotencyKey() throws Exception {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(ok()));

        assertThatCode(() -> client(2000).publish(COMMAND)).doesNotThrowAnyException();

        server.verify(postRequestedFor(urlEqualTo(PATH))
                .withHeader("X-Internal-Token", equalTo(TOKEN))
                .withRequestBody(matchingJsonPath("$.accountId", equalTo("acc_buyer_1")))
                .withRequestBody(matchingJsonPath("$.eventId", equalTo(BIZ_ID)))
                .withRequestBody(matchingJsonPath("$.eventType", equalTo("TRADE_ORDER_CREATED")))
                .withRequestBody(matchingJsonPath("$.topicKey", equalTo("CAT_FOOD_GRAIN")))
                .withRequestBody(matchingJsonPath("$.objectId", equalTo("item_20260901001")))
                .withRequestBody(matchingJsonPath("$.ts", equalTo("2026-11-29T10:00:00Z"))));

        JsonNode body = JSON.readTree(server.findAll(postRequestedFor(urlEqualTo(PATH))).get(0).getBodyAsString());
        List<String> fields = new ArrayList<>();
        body.fieldNames().forEachRemaining(fields::add);
        assertThat(fields)
                .as("PROFILE 契约 additionalProperties=false：只发声明的六个字段，不夹带 payload / 自由文本")
                .containsExactlyInAnyOrder("accountId", "eventId", "eventType", "topicKey", "objectId", "ts");
    }

    @Test
    @DisplayName("5.3 PROFILE 5xx：端口方法不抛异常（best-effort，不阻断下单/支付/验收），WARN 日志含上报失败与 bizId")
    void degradesWhenProfileReturns5xx() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(aResponse()
                .withStatus(500)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));

        try (LogCapture logs = new LogCapture(ProfileEventClient.class)) {
            assertThatCode(() -> client(2000).publish(COMMAND)).doesNotThrowAnyException();

            assertThat(logs.hasMessage(Level.WARN, "PROFILE 行为事件上报失败"))
                    .as("失败必须记 WARN 且含可辨识文本；实际日志：%s", logs.allMessages())
                    .isTrue();
            assertThat(logs.allMessages()).contains(BIZ_ID);
        }
        server.verify(postRequestedFor(urlEqualTo(PATH)));
    }

    @Test
    @DisplayName("5.3 PROFILE 读超时（200ms 超时 vs 1.5s 延迟）：端口方法不抛异常，WARN 日志含上报失败")
    void degradesOnReadTimeout() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(ok().withFixedDelay(1500)));

        try (LogCapture logs = new LogCapture(ProfileEventClient.class)) {
            long startedAt = System.nanoTime();
            assertThatCode(() -> client(200).publish(COMMAND)).doesNotThrowAnyException();

            assertThat((System.nanoTime() - startedAt) / 1_000_000L)
                    .as("读超时应在 200ms 档触发，不等满 1.5s 的延迟响应")
                    .isLessThan(1200);
            assertThat(logs.hasMessage(Level.WARN, "PROFILE 行为事件上报失败"))
                    .as("超时也必须降级为 WARN；实际日志：%s", logs.allMessages())
                    .isTrue();
        }
    }

    @Test
    @DisplayName("5.3 PROFILE 连不上：端口方法不抛异常（best-effort）")
    void degradesOnConnectionFailure() throws Exception {
        String unreachable = "http://127.0.0.1:" + closedPort();
        ProfileEventClient client = new ProfileEventClient(
                HttpTestClients.restClient(unreachable, 300, 300), TOKEN);

        try (LogCapture logs = new LogCapture(ProfileEventClient.class)) {
            assertThatCode(() -> client.publish(COMMAND)).doesNotThrowAnyException();
            assertThat(logs.hasMessage(Level.WARN, "PROFILE 行为事件上报失败")).isTrue();
        }
    }

    @Test
    @DisplayName("5.3 缺 PROFILE 必填 topicKey：不发请求、只记 WARN（不伪造品类码、不发必被 400 拒收的报文）")
    void skipsEventWithoutTopicKey() {
        ProfileEventCommand missingTopic = new ProfileEventCommand(
                "acc_buyer_1", "TRADE_ORDER_CREATED", BIZ_ID, Instant.parse("2026-11-29T10:00:00Z"), null, null);

        try (LogCapture logs = new LogCapture(ProfileEventClient.class)) {
            assertThatCode(() -> client(2000).publish(missingTopic)).doesNotThrowAnyException();

            assertThat(logs.hasMessage(Level.WARN, "PROFILE 行为事件未上报")).isTrue();
            assertThat(logs.allMessages()).contains("topicKey");
        }
        assertThat(server.findAll(postRequestedFor(urlEqualTo(PATH)))).isEmpty();
    }

    private ProfileEventClient client(int readTimeoutMs) {
        return new ProfileEventClient(
                HttpTestClients.restClient(server.baseUrl(), 500, readTimeoutMs),
                TOKEN);
    }

    private static ResponseDefinitionBuilder ok() {
        return aResponse().withStatus(200)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"code\":0,\"message\":\"成功\",\"data\":{\"received\":1,\"deduplicated\":0}}");
    }

    private static int closedPort() throws Exception {
        try (java.net.ServerSocket socket = new java.net.ServerSocket(0)) {
            return socket.getLocalPort();
        }
    }
}
