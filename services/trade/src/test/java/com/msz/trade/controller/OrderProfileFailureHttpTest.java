package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.ThrowingProfileEventPort;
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
 * 任务 5.3 的「PROFILE 上报失败不阻断交易」端到端验收：把{@link ThrowingProfileEventPort}
 * <b>注册成 Bean</b>，走 create → pay → ship → accept 四个 HTTP 调用，断言全部成功。
 *
 * <p>PROFILE 是行为埋点（{@code P-29}），失败不得让成交失败；本用例覆盖下单、支付、验收三处
 * 上报点（发货不上报 PROFILE，只作为验收前置动作）。</p>
 */
@WebMvcTest(controllers = OrderCommandController.class)
@Import(OrderProfileFailureHttpTest.Fixture.class)
@DisplayName("任务 5.3：PROFILE 上报抛异常时 create/pay/accept 仍成功")
class OrderProfileFailureHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    @Test
    @DisplayName("5.3 PROFILE 抛异常：create→pay→ship→accept 全部成功（accept=COMPLETED）")
    void profileFailureDoesNotBlockCreatePayOrAccept() throws Exception {
        String createBody = mockMvc.perform(json(post("/trade/orders"),
                        "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "profile-fail-create"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.escrowStatus").value("FROZEN"))
                .andReturn().getResponse().getContentAsString();
        String orderNo = objectMapper.readTree(createBody).get("data").get("orderId").asText();

        mockMvc.perform(post("/trade/orders/" + orderNo + "/pay").header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PAID"))
                .andExpect(jsonPath("$.data.simulated").value(true));

        mockMvc.perform(json(post("/trade/orders/" + orderNo + "/ship"), "{}")
                        .header("X-User-Id", Long.toString(SELLER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("SHIPPED"));

        mockMvc.perform(json(idem(post("/trade/orders/" + orderNo + "/accept"), "it-w3-14"),
                        "{\"result\":\"ACCEPTED\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Mfa", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("COMPLETED"))
                .andExpect(jsonPath("$.data.action").value("RELEASE"));

        long orderId = OrderNumbers.parse(orderNo);
        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("COMPLETED");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("RELEASED");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder builder, String body) {
        return builder.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** 测试装配：真实写用例 + <b>注册成 Bean 的抛异常 PROFILE 端口</b>。 */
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
            return new ThrowingProfileEventPort();
        }

        @Bean
        OrderIdempotencyGuard orderIdempotencyGuard() {
            return new FakeOrderIdempotencyGuard();
        }

        @Bean
        ReviewCommandService reviewCommandService(InMemoryTradeDb db) {
            return com.msz.trade.testsupport.TradeServiceFixture.reviewService(db.orderDao(), db, db.tradeReviewDao(),
                    new RecordingCredScorePort(), new SequenceIdGenerator());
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
    }

    /** 契约要求写操作携带 Idempotency-Key：统一在请求构建器上补头（用例只关心业务断言）。 */
    private static MockHttpServletRequestBuilder idem(MockHttpServletRequestBuilder builder, String key) {
        return builder.header("Idempotency-Key", key);
    }
}