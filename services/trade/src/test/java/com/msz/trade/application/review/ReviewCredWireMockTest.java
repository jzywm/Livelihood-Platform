package com.msz.trade.application.review;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.stubFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.infrastructure.client.CredScoreClient;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.testsupport.HttpTestClients;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.SequenceIdGenerator;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 7.1 的<b>端到端信用联动</b>验收：真实 {@link ReviewCommandService} + 真实
 * {@link CredScoreClient} + programmatic WireMock。
 *
 * <p>为什么还要这条：应用层用例用记录型端口只能看到 {@code bizId/points/subjectType}，
 * 看不到客户端写死的 {@code source=TRADE} / {@code eventType=TRADE_REVIEW}——而那正是 C-13/P-38
 * 的口径。本类从「互评提交」一路断言到「CRED 收到的请求体」，同时覆盖
 * CRED {@code 5xx} / 读超时下互评仍成功且行已提交（design D11 / Ruling 2）。</p>
 */
@DisplayName("任务 7.1：互评 → CRED 评分事件端到端（WireMock）")
class ReviewCredWireMockTest {

    private static final String TOKEN = "test-internal-token";
    private static final String PATH = "/cred/score/events";
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final ObjectMapper JSON = new ObjectMapper();

    private WireMockServer server;
    private InMemoryTradeDb db;

    @BeforeEach
    void setUp() {
        server = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        server.start();
        db = new InMemoryTradeDb();
    }

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop();
        }
    }

    @Test
    @DisplayName("7.1 互评成功 → CRED 收到 source=TRADE / eventType=TRADE_REVIEW / bizId=trev_… / subjectType=MERCHANT / points=+5")
    void reviewReportsFullCredEventBody() throws Exception {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(200, "{\"code\":0,\"message\":\"OK\"}")));
        OrderEntity order = seedCompletedOrder();
        ReviewCommandService service = service(2000);

        String reviewId = service.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                new TradeReviewBody(5, "货真价实", null));

        server.verify(1, postRequestedFor(urlEqualTo(PATH)));
        JsonNode body = JSON.readTree(
                server.findAll(postRequestedFor(urlEqualTo(PATH))).get(0).getBodyAsString());
        assertThat(body.path("source").asText()).as("C-13：来源固定 TRADE").isEqualTo("TRADE");
        assertThat(body.path("eventType").asText()).isEqualTo("TRADE_REVIEW");
        assertThat(body.path("bizId").asText()).as("bizId = reviewId").isEqualTo(reviewId);
        assertThat(body.path("subjectId").asText()).isEqualTo(Long.toString(SELLER));
        assertThat(body.path("subjectType").asText()).isEqualTo("MERCHANT");
        assertThat(body.path("points").decimalValue()).isEqualByComparingTo(new BigDecimal("5"));
    }

    @Test
    @DisplayName("7.1 CRED 5xx：互评仍成功、行已提交，日志含「CRED 评分事件上报失败」")
    void reviewSucceedsWhenCredReturns5xx() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(500,
                "{\"code\":5000,\"message\":\"内部错误\",\"data\":null}")));
        OrderEntity order = seedCompletedOrder();
        ReviewCommandService service = service(2000);

        try (LogCapture logs = new LogCapture(CredScoreClient.class)) {
            String reviewId = service.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                    new TradeReviewBody(4, null, null));
            assertThat(reviewId).startsWith("trev_");
            assertThat(logs.hasMessage("CRED 评分事件上报失败"))
                    .as("实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(db.tradeReviewDao().selectByOrderIdAndReviewer(order.getOrderId(), BUYER))
                .as("上报失败不回滚互评").isNotNull();
    }

    @Test
    @DisplayName("7.1 CRED 读超时：互评仍成功、行已提交（200ms 超时 vs 1.5s 延迟）")
    void reviewSucceedsWhenCredTimesOut() {
        server.stubFor(post(urlEqualTo(PATH)).willReturn(json(200, "{\"code\":0}")
                .withFixedDelay(1500)));
        OrderEntity order = seedCompletedOrder();
        ReviewCommandService service = service(200);

        long startedAt = System.nanoTime();
        String reviewId = service.review(OrderNumbers.toApi(order.getOrderId()), buyer(),
                new TradeReviewBody(2, null, null));

        assertThat(reviewId).startsWith("trev_");
        assertThat((System.nanoTime() - startedAt) / 1_000_000L)
                .as("读超时按 200ms 档触发，不等满 1.5s").isLessThan(1200);
        assertThat(db.tradeReviewDao().selectByOrderIdAndReviewer(order.getOrderId(), BUYER)).isNotNull();
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private ReviewCommandService service(int readTimeoutMs) {
        CredScoreClient cred = new CredScoreClient(
                HttpTestClients.restClient(server.baseUrl(), 300, readTimeoutMs), TOKEN);
        return com.msz.trade.testsupport.TradeServiceFixture.reviewService(db.orderDao(), db, db.tradeReviewDao(), cred,
                new SequenceIdGenerator());
    }

    private OrderEntity seedCompletedOrder() {
        OrderEntity order = new OrderEntity();
        order.setOrderId(980_000L + db.orderCount());
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus("COMPLETED");
        order.setIdemKey("seed-cred-" + db.orderCount());
        order.setCreatedAt(LocalDateTime.of(2026, 11, 20, 10, 0));
        db.seed(order, null);
        return order;
    }

    private static OrderActor buyer() {
        return new OrderActor(BUYER, "CONSUMER", true);
    }

    private static com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder json(int status,
                                                                                       String body) {
        return aResponse()
                .withStatus(status)
                .withHeader("Content-Type", "application/json")
                .withBody(body);
    }
}