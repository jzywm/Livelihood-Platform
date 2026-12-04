package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SeckillVoucherResult;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSeckillVoucherPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import java.math.BigDecimal;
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
 * P-47 留痕验收：秒杀凭证已在 PROD 原子核销后，若订单落库失败，必须 WARN「凭证已核销、不可回滚」
 * 并带 voucher / orderId 上下文；接口按统一错误出口返回 {@code 500 + 5000}，行为不变。
 */
@WebMvcTest(controllers = OrderCommandController.class)
@Import(OrderSeckillRollbackHttpTest.Fixture.class)
@DisplayName("P-47：凭证核销后订单落库失败 → 500 + 5000 且日志含「不可回滚」")
class OrderSeckillRollbackHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final String VOUCHER = "skv_rollback_1";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @Autowired
    private RecordingSeckillVoucherPort seckill;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    @Test
    @DisplayName("P-47 凭证核销成功 + 订单落库抛异常 → 500 + 5000，日志含「不可回滚」与 voucher，订单 0 行")
    void consumedVoucherIsLoggedWhenOrderInsertFails() throws Exception {
        seckill.returning(new SeckillVoucherResult("act_20261111", ITEM_ID, 1));
        db.failNextInsert();

        try (LogCapture logs = new LogCapture(OrderCommandService.class)) {
            mockMvc.perform(json(post("/trade/orders"),
                            "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\",\"seckillVoucher\":\"" + VOUCHER + "\"}")
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("Idempotency-Key", "seckill-db-fail"))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.code").value(ErrorCode.INTERNAL_ERROR));
            assertThat(logs.hasMessage("不可回滚"))
                    .as("必须留痕「凭证已核销、不可回滚」；实际日志：%s", logs.allMessages()).isTrue();
            assertThat(logs.hasMessage(VOUCHER)).as("日志必须带 voucher 上下文").isTrue();
        }

        assertThat(seckill.consumeCount()).as("凭证只核销一次").isEqualTo(1);
        assertThat(db.orderCount()).as("订单未落库").isZero();
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder builder, String body) {
        return builder.contentType(MediaType.APPLICATION_JSON).content(body);
    }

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
        SeckillVoucherPort seckillVoucherPort() {
            return new RecordingSeckillVoucherPort();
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
                                                SeckillVoucherPort seckillVoucherPort,
                                                OrderIdempotencyGuard orderIdempotencyGuard) {
            return com.msz.trade.testsupport.TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prodItemPort, deliveryPort, splitPort,
                    profileEventPort, seckillVoucherPort, orderIdempotencyGuard, db,
                    new SequenceIdGenerator(), new HashChainService(), new BigDecimal("0.01"));
        }
    }
}