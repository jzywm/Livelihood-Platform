package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 任务 4.1 / 4.2 的 HTTP 层验收：真实 controller + 真实错误出口 + 真实验收用例（内存表替身）。
 *
 * <p><b>覆盖</b>：带 MFA 验收 200（COMPLETED + action=RELEASE）、无 MFA → {@code 403 + 2003} 且状态不变、
 * {@code X-User-Mfa} 非逐字 {@code "true"} 同样 2003、他人 → {@code 403 + 2002} 且响应无业务字段、
 * 拒绝 → REFUNDING + REFUND、再次验收 3007、从 SHIPPED 两跳。真库版本见
 * {@code OrderQueryMysqlTest}。</p>
 */
@WebMvcTest(controllers = OrderCommandController.class)
@Import(OrderAcceptHttpTest.Fixture.class)
@DisplayName("任务 4.1/4.2：验收 HTTP 状态码、MFA 与响应形状")
class OrderAcceptHttpTest {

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
    private RecordingSplitPort split;

    @BeforeEach
    void cleanState() {
        db.reset();
        // RecordingSplitPort 由 Fixture 复用：清理调用记录
        split.reset();
    }

    @Test
    @DisplayName("4.1 带 MFA 验收通过 → 200 + COMPLETED + action=RELEASE，托管 RELEASED 且分账被调用")
    void acceptWithMfaReturns200AndCompletes() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept"), "it-w3-1"),
                        "{\"result\":\"ACCEPTED\",\"note\":\"包装完好\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.orderId").value(OrderNumbers.toApi(orderId)))
                .andExpect(jsonPath("$.data.status").value("COMPLETED"))
                .andExpect(jsonPath("$.data.action").value("RELEASE"));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("RELEASED");
        assertThat(split.commands()).hasSize(1);
    }

    @Test
    @DisplayName("4.2 验收同键重放 → 两次 200 + COMPLETED，事件/托管/分账各只变更一次")
    void acceptReplayReturnsFirstResultWithoutSecondSideEffect() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");
        String url = "/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept";

        for (int i = 0; i < 2; i++) {
            mockMvc.perform(json(idem(post(url), "http-accept-replay"),
                            "{\"result\":\"ACCEPTED\"}")
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("X-User-Mfa", "true"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.status").value("COMPLETED"))
                    .andExpect(jsonPath("$.data.action").value("RELEASE"));
        }

        assertThat(db.eventsOf(orderId)).as("重放不得多写时间轴事件").hasSize(1);
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(orderId).getStatus()).as("托管只释放一次").isEqualTo("RELEASED");
        assertThat(split.commands()).as("分账出口只调用一次").hasSize(1);
    }

    @Test
    @DisplayName("4.1 无 MFA → 403 + 2003（data=null），订单与托管均不变")
    void acceptWithoutMfaReturns403And2003() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept"), "it-w3-2"),
                        "{\"result\":\"ACCEPTED\"}")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.MFA_REQUIRED))
                .andExpect(jsonPath("$.data").value(nullValue()));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
    }

    @Test
    @DisplayName("Ruling 2 X-User-Mfa 必须逐字 \"true\"：\"TRUE\" / \"1\" 一律 403 + 2003")
    void acceptWithNonLiteralMfaReturns403And2003() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");

        for (String mfa : List.of("TRUE", "True", "1", " true")) {
            mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept"), "it-w3-3"),
                            "{\"result\":\"ACCEPTED\"}")
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("X-User-Mfa", mfa))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value(ErrorCode.MFA_REQUIRED));
        }
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
    }

    @Test
    @DisplayName("4.1 他人（即使带 MFA）→ 403 + 2002，响应体不含商品名与金额（先身份后 MFA）")
    void acceptByOtherUserReturns403And2002WithoutBusinessFields() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept"), "it-w3-4"),
                        "{\"result\":\"ACCEPTED\"}")
                        .header("X-User-Id", Long.toString(OTHER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString(ITEM_NAME))))
                .andExpect(content().string(not(containsString("128.50"))));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_ACCEPTANCE");
    }

    @Test
    @DisplayName("4.2 FULL_REJECT → 200 + REFUNDING + action=REFUND，托管仍 FROZEN；再次验收 422 + 3007")
    void rejectReturns200AndStopsAtRefunding() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(orderId);

        mockMvc.perform(json(idem(post("/trade/orders/" + orderNo + "/accept"), "it-w3-5"), "{\"result\":\"FULL_REJECT\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("REFUNDING"))
                .andExpect(jsonPath("$.data.action").value("REFUND"));

        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
        assertThat(split.commands()).isEmpty();

        mockMvc.perform(json(idem(post("/trade/orders/" + orderNo + "/accept"), "it-w3-6"), "{\"result\":\"ACCEPTED\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(ErrorCode.STATUS_NOT_ALLOWED));
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("REFUNDING");
    }

    @Test
    @DisplayName("Ruling 1 从 SHIPPED 起两跳 → 200 + COMPLETED，事件只有一条 ACCEPTED（note 含两跳标记）")
    void acceptFromShippedMakesTwoHops() throws Exception {
        long orderId = seed("SHIPPED");

        mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept"), "it-w3-7"),
                        "{\"result\":\"ACCEPTED\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMPLETED"));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("RELEASED");
        List<OrderEventEntity> events = db.eventsOf(orderId);
        assertThat(events).hasSize(1);
        assertThat(events.get(0).getNote()).contains("由 SHIPPED 两跳");
    }

    @Test
    @DisplayName("4.1 非法验收枚举 → 400 + 1003；缺 result → 400 + 1001")
    void illegalAcceptTypeReturns400() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");
        String orderNo = OrderNumbers.toApi(orderId);

        mockMvc.perform(json(idem(post("/trade/orders/" + orderNo + "/accept"), "it-w3-8"), "{\"result\":\"PARTIAL\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_RANGE));

        mockMvc.perform(json(idem(post("/trade/orders/" + orderNo + "/accept"), "it-w3-9"), "{}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_MISSING));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private long seed(String status) {
        long orderId = 550_000L + db.orderCount();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 0);
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName(ITEM_NAME);
        order.setQty(2);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus(status);
        order.setIdemKey("accept-seed-" + orderId);
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 1);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("accept-seed-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return orderId;
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder builder, String body) {
        return builder.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** 测试装配：真实验收用例 + 内存表/端口替身（不连库、不连 Redis、不连 PROD）。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class Fixture {

        @Bean
        InMemoryTradeDb inMemoryTradeDb() {
            return new InMemoryTradeDb();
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
        OrderIdempotencyGuard orderIdempotencyGuard() {
            return new FakeOrderIdempotencyGuard();
        }

        @Bean
        OrderCommandService orderCommandService(InMemoryTradeDb db,
                                                ProdItemPort prodItemPort,
                                                DeliveryPort deliveryPort,
                                                SplitPort splitPort,
                                                ProfileEventPort profileEventPort,
                                                OrderIdempotencyGuard orderIdempotencyGuard) {
            return com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prodItemPort, deliveryPort, splitPort,
                    profileEventPort, orderIdempotencyGuard, db, new SequenceIdGenerator(),
                    new HashChainService(), new BigDecimal("0.01"));
        }

        @Bean
        ReviewCommandService reviewCommandService(InMemoryTradeDb db) {
            return com.msz.trade.testsupport.TradeServiceFixture.reviewService(db.orderDao(), db, db.tradeReviewDao(),
                    new RecordingCredScorePort(), new SequenceIdGenerator());
        }
    }

    /** 契约要求写操作携带 Idempotency-Key：统一在请求构建器上补头（用例只关心业务断言）。 */
    private static MockHttpServletRequestBuilder idem(MockHttpServletRequestBuilder builder, String key) {
        return builder.header("Idempotency-Key", key);
    }
}