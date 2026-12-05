package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderDeliveryWiring;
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
import com.msz.trade.testsupport.FailingDeliveryPort;
import com.msz.trade.testsupport.FailingSplitPort;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingCredScorePort;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 任务 4.3 端到端收口（Ruling 9）：把既有的 {@link FailingDeliveryPort} / {@link FailingSplitPort}
 * <b>注册成 Bean</b>（不是手工 new 到用例里），断言端口抛异常时下单与验收仍返回成功，且日志含
 * 「配送单未建」「分账未执行」两类可辨识文本。
 *
 * <p>这条用例覆盖的是「装配层有没有把异常兜住」——端口异常若冒到 controller，HTTP 会变成 500；
 * 只有走真实 Spring 装配 + 真实 controller + 真实日志出口，才能证明 best-effort 承诺成立。</p>
 */
@WebMvcTest(controllers = OrderCommandController.class)
@Import(OrderOutboundFailureHttpTest.Fixture.class)
@DisplayName("任务 4.3：SplitPort / DeliveryPort 抛异常时下单与验收仍成功（日志可辨识）")
class OrderOutboundFailureHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    @Test
    @DisplayName("4.3 配送端口抛异常 → 下单仍 200 + FROZEN，日志含「配送单未建」")
    void failingDeliveryPortDoesNotBlockCreate() throws Exception {
        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            // 坐标成对 + 取货点齐备（TradeServiceFixture.pickup）：请求真的会走到配送端口，才验证得了「端口异常不阻断」
            mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\",\"receiverLng\":114.5186,\"receiverLat\":38.0452}")
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("Idempotency-Key", "e2e-delivery-fail"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                    .andExpect(jsonPath("$.data.escrowStatus").value("FROZEN"));
            assertThat(logs.hasMessage("配送单未建"))
                    .as("端口异常必须记「配送单未建」；实际日志：%s", logs.allMessages())
                    .isTrue();
        }
        assertThat(db.orderCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("4.3 分账端口抛异常 → 验收仍 200 + COMPLETED + 托管 RELEASED，日志含「分账未执行」")
    void failingSplitPortDoesNotBlockAccept() throws Exception {
        long orderId = seed("PENDING_ACCEPTANCE");
        try (LogCapture logs = new LogCapture(OrderCommandService.class)) {
            mockMvc.perform(json(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/accept"), "it-w3-13"),
                            "{\"result\":\"ACCEPTED\"}")
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("X-User-Mfa", "true"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.status").value("COMPLETED"));
            assertThat(logs.hasMessage("分账未执行"))
                    .as("端口异常必须记「分账未执行」；实际日志：%s", logs.allMessages())
                    .isTrue();
        }
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("RELEASED");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private long seed(String status) {
        long orderId = 560_000L + db.orderCount();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 0);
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
        order.setIdemKey("e2e-seed-" + orderId);
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 1);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("e2e-seed-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return orderId;
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder builder, String body) {
        return builder.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** 测试装配：真实写用例 + <b>注册成 Bean 的失败端口</b>（Ruling 9）。 */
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
            return new FailingDeliveryPort();
        }

        @Bean
        SplitPort splitPort() {
            return new FailingSplitPort();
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