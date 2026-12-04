package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.review.ItemReviewQueryService;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSeckillVoucherPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 任务 7.1 / 7.2 的 HTTP 层验收：真实 controller + 真实 {@code GlobalExceptionHandler} +
 * 真实应用层（内存表替身）。
 *
 * <p><b>为什么必须走 HTTP</b>：{@code 401/403/422} 与业务码的映射、以及「越权响应不含业务字段」
 * 只在 Jackson 序列化之后才证明得了；内部读的 {@code X-Internal-Token} 也只在真实 MVC 请求里
 * 才会经过 controller 的头解析。</p>
 */
@WebMvcTest(controllers = {OrderCommandController.class, InternalReviewController.class})
@Import(ReviewHttpTest.Fixture.class)
@TestPropertySource(properties = "trade.internal-token=test-internal-token")
@DisplayName("任务 7.1/7.2：互评与内部评价读的 HTTP 形状")
class ReviewHttpTest {

    private static final String INTERNAL_TOKEN = "test-internal-token";
    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @Autowired
    private RecordingCredScorePort cred;

    @BeforeEach
    void cleanState() {
        db.reset();
        cred.clear();
    }

    // ------------------------------------------------------------------
    // 7.1 POST /trade/orders/{orderId}/review
    // ------------------------------------------------------------------

    @Test
    @DisplayName("7.1 首次互评 → 200，data.reviewId 为 trev_ 前缀；CRED 收到 bizId=reviewId")
    void firstReviewReturns200WithTrevId() throws Exception {
        long orderId = seedOrder("COMPLETED");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/review"), "it-w3-15"),
                        "{\"rating\":5,\"comment\":\"货真价实\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-Request-Id", "trace-review-ok"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.reviewId").value(org.hamcrest.Matchers.startsWith("trev_")))
                .andExpect(jsonPath("$.traceId").value("trace-review-ok"));

        assertThat(cred.commands()).hasSize(1);
        assertThat(cred.commands().get(0).subjectType()).isEqualTo("MERCHANT");
        assertThat(cred.commands().get(0).subjectId()).isEqualTo(Long.toString(SELLER));
        assertThat(cred.commands().get(0).points()).isEqualByComparingTo(new BigDecimal("5"));
    }

    @Test
    @DisplayName("7.1 同方第二次 → 422 + 3007（data=null），互评行仍 1 条")
    void secondReviewBySamePartyReturns422And3007() throws Exception {
        long orderId = seedOrder("COMPLETED");
        review(orderId, "{\"rating\":5}");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/review"), "it-w3-16"),
                        "{\"rating\":4}")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(ErrorCode.STATUS_NOT_ALLOWED))
                .andExpect(jsonPath("$.data").value(nullValue()));

        assertThat(db.reviewCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("7.1 未完成订单（PENDING_ACCEPTANCE）→ 422 + 3007，不写行")
    void reviewOnUncompletedOrderReturns422And3007() throws Exception {
        long orderId = seedOrder("PENDING_ACCEPTANCE");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/review"), "it-w3-17"),
                        "{\"rating\":5}")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.reviewCount()).isZero();
    }

    @Test
    @DisplayName("7.1 非双方 → 403 + 2002，响应体不含商品名与金额")
    void reviewByNonParticipantReturns403WithoutBusinessFields() throws Exception {
        long orderId = seedOrder("COMPLETED");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/review"), "it-w3-18"),
                        "{\"rating\":5}")
                        .header("X-User-Id", Long.toString(OTHER)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString(ITEM_NAME))))
                .andExpect(content().string(not(containsString("128.50"))));
        assertThat(db.reviewCount()).isZero();
    }

    @Test
    @DisplayName("7.1 评分越界（6）→ 400 + 1002（Bean Validation 统一出口）")
    void ratingOutOfRangeReturns400And1002() throws Exception {
        long orderId = seedOrder("COMPLETED");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/review"), "it-w3-19"),
                        "{\"rating\":6}")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT));
        assertThat(db.reviewCount()).isZero();
    }

    // ------------------------------------------------------------------
    // 7.2 GET /trade/internal/items/{itemId}/reviews
    // ------------------------------------------------------------------

    @Test
    @DisplayName("7.2 有效 Token → 200：reviewCount / positiveRate / page / pageSize / total / items 齐备")
    void internalReadWithValidTokenReturnsAggregation() throws Exception {
        seedReview(ITEM_ID, 5, "很好", 1);
        seedReview(ITEM_ID, 4, "不错", 2);
        seedReview(ITEM_ID, 3, "一般", 3);
        seedReview(ITEM_ID, 2, null, 4);

        mockMvc.perform(get("/trade/internal/items/" + ITEM_ID + "/reviews")
                        .header("X-Internal-Token", INTERNAL_TOKEN)
                        .header("X-Request-Id", "trace-internal"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.itemId").value(ITEM_ID))
                .andExpect(jsonPath("$.data.reviewCount").value(4))
                .andExpect(jsonPath("$.data.positiveRate").value("0.5000"))
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.pageSize").value(20))
                .andExpect(jsonPath("$.data.total").value(4))
                .andExpect(jsonPath("$.data.items.length()").value(4))
                .andExpect(jsonPath("$.data.items[0].reviewId")
                        .value(org.hamcrest.Matchers.startsWith("trev_")))
                .andExpect(jsonPath("$.data.items[0].orderId")
                        .value(org.hamcrest.Matchers.startsWith("O-")))
                .andExpect(jsonPath("$.data.items[0].rating").value(2))
                .andExpect(jsonPath("$.data.items[0].content").value(""))
                .andExpect(jsonPath("$.data.items[0].buyerNameMasked")
                        .value(org.hamcrest.Matchers.startsWith("用户***")))
                .andExpect(jsonPath("$.data.items[0].createdAt").isString())
                .andExpect(jsonPath("$.traceId").value("trace-internal"));
    }

    @Test
    @DisplayName("7.2 缺 X-Internal-Token → 401 + 2001，响应不含任何评价内容")
    void internalReadWithoutTokenReturns401() throws Exception {
        seedReview(ITEM_ID, 5, "很好", 1);

        mockMvc.perform(get("/trade/internal/items/" + ITEM_ID + "/reviews"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(ErrorCode.UNAUTHORIZED))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString("reviewId"))))
                .andExpect(content().string(not(containsString("很好"))));
    }

    @Test
    @DisplayName("7.2 Token 不匹配 → 401 + 2001（不是 403，也不回评价内容）")
    void internalReadWithWrongTokenReturns401() throws Exception {
        mockMvc.perform(get("/trade/internal/items/" + ITEM_ID + "/reviews")
                        .header("X-Internal-Token", "wrong-token"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(ErrorCode.UNAUTHORIZED));
    }

    @Test
    @DisplayName("7.2 无评价 → 200 + reviewCount=0 + positiveRate=\"0.0000\" + items 空数组")
    void internalReadWithoutReviewsReturnsEmptyAggregation() throws Exception {
        mockMvc.perform(get("/trade/internal/items/" + ITEM_ID + "/reviews")
                        .header("X-Internal-Token", INTERNAL_TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.itemId").value(ITEM_ID))
                .andExpect(jsonPath("$.data.reviewCount").value(0))
                .andExpect(jsonPath("$.data.positiveRate").value("0.0000"))
                .andExpect(jsonPath("$.data.total").value(0))
                .andExpect(jsonPath("$.data.items.length()").value(0));
    }

    @Test
    @DisplayName("7.2 分页参数透传：page=2&pageSize=1 回第 2 条，reviewCount 仍是全量")
    void internalReadPaginates() throws Exception {
        seedReview(ITEM_ID, 5, "第一条", 1);
        seedReview(ITEM_ID, 4, "第二条", 2);

        mockMvc.perform(get("/trade/internal/items/" + ITEM_ID + "/reviews")
                        .param("page", "2")
                        .param("pageSize", "1")
                        .header("X-Internal-Token", INTERNAL_TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.page").value(2))
                .andExpect(jsonPath("$.data.pageSize").value(1))
                .andExpect(jsonPath("$.data.reviewCount").value(2))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].rating").value(5));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private void review(long orderId, String body) throws Exception {
        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/review"), "it-w3-20"), body)
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk());
    }

    private long seedOrder(String status) {
        long orderId = 660_000L + db.orderCount();
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName(ITEM_NAME);
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus(status);
        order.setIdemKey("seed-http-" + db.orderCount());
        order.setCreatedAt(LocalDateTime.of(2026, 11, 20, 10, 0));
        db.seed(order, null);
        return orderId;
    }

    private void seedReview(String itemId, int rating, String comment, int minute) {
        TradeReviewEntity review = new TradeReviewEntity();
        review.setReviewId(990_000L + db.reviewCount());
        review.setOrderId(770_000L + db.reviewCount());
        review.setItemId(itemId);
        review.setReviewerId(BUYER + db.reviewCount());
        review.setRevieweeId(SELLER);
        review.setRating(rating);
        review.setComment(comment);
        review.setCreatedAt(LocalDateTime.of(2026, 11, 25, 10, minute));
        db.tradeReviewDao().insert(review);
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder builder, String body) {
        return builder.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** 测试装配：内存表 + 端口替身（不连库、不连 Redis、不出网）。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class Fixture {

        @Bean
        InMemoryTradeDb inMemoryTradeDb() {
            return new InMemoryTradeDb();
        }

        @Bean
        IdGenerator idGenerator() {
            return new SequenceIdGenerator();
        }

        @Bean
        ProdItemPort prodItemPort() {
            return new StubProdItemPort().put(new ProdItemInfo(
                    ITEM_ID, ITEM_NAME, new BigDecimal("128.50"), "s_" + SELLER, "LISTED", "农资"));
        }

        @Bean
        DeliveryPort deliveryPort() {
            return new RecordingDeliveryPort();
        }

        @Bean
        SplitPort splitPort() {
            return new RecordingSplitPort();
        }

        @Bean
        ProfileEventPort profileEventPort() {
            return new RecordingProfileEventPort();
        }

        @Bean
        SeckillVoucherPort seckillVoucherPort() {
            return new RecordingSeckillVoucherPort();
        }

        @Bean
        CredScorePort credScorePort() {
            return new RecordingCredScorePort();
        }

        @Bean
        OrderIdempotencyGuard orderIdempotencyGuard() {
            return new FakeOrderIdempotencyGuard();
        }

        @Bean
        OrderCommandService orderCommandService(OrderIdempotencyGuard guard,
                                                ProdItemPort prodItemPort,
                                                DeliveryPort deliveryPort,
                                                SplitPort splitPort,
                                                ProfileEventPort profileEventPort,
                                                SeckillVoucherPort seckillVoucherPort,
                                                IdGenerator idGenerator,
                                                InMemoryTradeDb db) {
            return com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prodItemPort, deliveryPort, splitPort,
                    profileEventPort, seckillVoucherPort, guard, db, idGenerator,
                    new HashChainService(), new BigDecimal("0.01"));
        }

        @Bean
        ReviewCommandService reviewCommandService(CredScorePort credScorePort,
                                                  IdGenerator idGenerator,
                                                  InMemoryTradeDb db) {
            return com.msz.trade.testsupport.TradeServiceFixture.reviewService(
                    db.orderDao(), db, db.tradeReviewDao(), credScorePort, idGenerator);
        }

        @Bean
        ItemReviewQueryService itemReviewQueryService(InMemoryTradeDb db) {
            return new ItemReviewQueryService(db.tradeReviewDao());
        }
    }

    /** 契约要求写操作携带 Idempotency-Key：统一在请求构建器上补头（用例只关心业务断言）。 */
    private static MockHttpServletRequestBuilder idem(MockHttpServletRequestBuilder builder, String key) {
        return builder.header("Idempotency-Key", key);
    }
}