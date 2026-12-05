package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.evidence.HashChainService;
import com.msz.trade.application.order.OrderCommandService;
import com.msz.trade.application.order.OrderDeliveryWiring;
import com.msz.trade.application.order.OrderIdempotencyGuard;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.LogCapture;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.msz.trade.testsupport.TradeServiceFixture;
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
 * 任务 3.1 验收（HTTP 级）：下单收货坐标「成对、范围、6 位小数」（spec「下单收货坐标成对可选」）。
 *
 * <p><b>逐 Scenario 对齐</b>：</p>
 * <ul>
 *   <li><b>只传一个坐标</b> → {@code 400 + 1002}，MUST NOT 创建订单；</li>
 *   <li><b>坐标越界</b> → {@code 400 + 1002}，MUST NOT 创建订单；</li>
 *   <li>补充：超 6 位小数同属「格式不合法」→ {@code 400 + 1002}；</li>
 *   <li>补充：<b>都不传合法</b>（普通下单照常 {@code 200}），证明「可选」没被写成必填；</li>
 *   <li>补充（G3，<b>如实记录当前行为</b>）：坐标为显式 {@code null} 成对 → 合法 {@code 200}、不建单；
 *       坐标为 {@code ""} 成对 → Jackson 把空串强转成 {@code null}，故服务层收不到空串、
 *       语义等价「未携带」（{@code 200} 落单、不建单）。契约只声明「可选 / 成对」，未声明空串语义；
 *       这是已记录的行为，不是漏测（G5 报告 DEVIATION）。</li>
 * </ul>
 *
 * <p><b>为什么必须走 HTTP</b>：{@code 1002} 是错误出口翻译后的业务码，且「不落单」要看订单表行数；
 * 只有经真实 controller + 真实 {@code GlobalExceptionHandler} 才证明得了。</p>
 */
@WebMvcTest(controllers = OrderCommandController.class)
@Import(OrderDeliveryCoordHttpTest.Fixture.class)
@DisplayName("任务 3.1：收货坐标成对可选（只传一个 / 越界 / 超精度 → 400 + 1002 且不落单）")
class OrderDeliveryCoordHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @Autowired
    private DeliveryPort deliveryPort;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    @Test
    @DisplayName("3.1 只传 receiverLng → 400 + 1002，不落单")
    void onlyLongitudeIsRejected() throws Exception {
        mockMvc.perform(json(orderBody("\"receiverLng\":114.511"))
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "coord-only-lng"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT))
                .andExpect(jsonPath("$.data").value(nullValue()));
        assertThat(db.orderCount()).as("参数非法不得落单").isZero();
    }

    @Test
    @DisplayName("3.1 只传 receiverLat → 400 + 1002，不落单")
    void onlyLatitudeIsRejected() throws Exception {
        mockMvc.perform(json(orderBody("\"receiverLat\":38.042"))
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "coord-only-lat"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("3.1 经度越界（181 / -181）与纬度越界（91 / -91）→ 400 + 1002，不落单")
    void outOfRangeCoordinatesAreRejected() throws Exception {
        for (String extra : new String[] {
                "\"receiverLng\":181,\"receiverLat\":38.042",
                "\"receiverLng\":-181,\"receiverLat\":-38.042",
                "\"receiverLng\":114.511,\"receiverLat\":91",
                "\"receiverLng\":114.511,\"receiverLat\":-91"}) {
            mockMvc.perform(json(orderBody(extra))
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("Idempotency-Key", "coord-range-" + Math.abs(extra.hashCode())))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT));
        }
        assertThat(db.orderCount()).as("越界不得落单").isZero();
    }

    @Test
    @DisplayName("3.1 超 6 位小数（114.5110001）→ 400 + 1002，不落单")
    void tooManyDecimalPlacesAreRejected() throws Exception {
        mockMvc.perform(json(orderBody("\"receiverLng\":114.5110001,\"receiverLat\":38.042"))
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "coord-precision"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("3.1 都不传 → 200（普通下单，只是不建配送单）")
    void bothOmittedIsLegal() throws Exception {
        mockMvc.perform(json(orderBody(null))
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "coord-none"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.orderId").value(org.hamcrest.Matchers.startsWith("O-")));
        assertThat(db.orderCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 成对且合法（6 位小数）→ 200，订单照常落库")
    void pairedCoordinatesAreAccepted() throws Exception {
        mockMvc.perform(json(orderBody("\"receiverLng\":114.511000,\"receiverLat\":38.042000"))
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "coord-ok"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK));
        assertThat(db.orderCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("G3 坐标为空串（\"\"）成对 → 如实记录当前行为：等价「未携带」，200 落单、deliveryOrderId=null、不建单")
    void blankCoordinateStringsAreTreatedAsAbsent() throws Exception {
        int recordedBefore = ((RecordingDeliveryPort) deliveryPort).commands().size();

        try (LogCapture logs = new LogCapture(OrderDeliveryWiring.class)) {
            mockMvc.perform(json(orderBody("\"receiverLng\":\"\",\"receiverLat\":\"\""))
                            .header("X-User-Id", Long.toString(BUYER))
                            .header("Idempotency-Key", "coord-empty-string"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                    .andExpect(jsonPath("$.data.orderId").value(org.hamcrest.Matchers.startsWith("O-")));
            assertThat(logs.hasMessage(ch.qos.logback.classic.Level.WARN, "收货坐标缺失"))
                    .as("空串等价未携带：WARN 记缺失原因，实际日志：%s", logs.allMessages()).isTrue();
        }
        assertThat(db.orderCount()).as("空串等价未携带 → 订单照常落单").isEqualTo(1);
        assertThat(((RecordingDeliveryPort) deliveryPort).commands())
                .as("空串等价未携带 → MUST NOT 调用 DELIVERY 建单").hasSize(recordedBefore);
        assertThat(db.selectOrder(db.selectAnyOrderId()).getDeliveryOrderId())
                .as("未建单 → deliveryOrderId 保持 null（不拿交易单号兜底）").isNull();
    }

    @Test
    @DisplayName("G3 坐标显式 null 成对（null + null）→ 200 合法、订单落库但不建配送单")
    void explicitNullCoordinatePairIsLegalWithoutDelivery() throws Exception {
        int recordedBefore = ((RecordingDeliveryPort) deliveryPort).commands().size();

        mockMvc.perform(json(orderBody("\"receiverLng\":null,\"receiverLat\":null"))
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "coord-explicit-null"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.orderId").value(org.hamcrest.Matchers.startsWith("O-")));

        assertThat(db.orderCount()).as("null 成对 = 未携带 → 合法下单").isEqualTo(1);
        assertThat(((RecordingDeliveryPort) deliveryPort).commands())
                .as("未携带收货坐标 MUST NOT 调用 DELIVERY 建单").hasSize(recordedBefore);
    }

    /** 下单请求体；{@code extra} 为附加的坐标片段（{@code null} 表示不带坐标）。 */
    private static String orderBody(String extra) {
        String base = "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,"
                + "\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\","
                + "\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"";
        return extra == null ? base + "}" : base + "," + extra + "}";
    }

    private static MockHttpServletRequestBuilder json(String body) {
        return post("/trade/orders").contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** 测试装配：真实写用例（内存表替身）+ 真实互评用例（controller 构造器需要）。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class Fixture {

        @Bean
        InMemoryTradeDb inMemoryTradeDb() {
            return new InMemoryTradeDb();
        }

        @Bean
        ProdItemPort prodItemPort() {
            return new StubProdItemPort().put(new ProdItemInfo(
                    ITEM_ID, "小麦种子（50kg/袋）", new BigDecimal("128.50"),
                    "s_" + SELLER, "LISTED", "农资"));
        }

        @Bean
        DeliveryPort deliveryPort() {
            return new RecordingDeliveryPort();
        }

        @Bean
        ProfileEventPort profileEventPort() {
            return new RecordingProfileEventPort();
        }

        @Bean
        SplitPort splitPort() {
            return new RecordingSplitPort();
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
            return TradeServiceFixture.service(
                    db.orderDao(), db.orderEventDao(), prodItemPort, deliveryPort, splitPort,
                    profileEventPort, orderIdempotencyGuard, db, new SequenceIdGenerator(),
                    new HashChainService(), new BigDecimal("0.01"));
        }

        @Bean
        ReviewCommandService reviewCommandService(InMemoryTradeDb db) {
            return TradeServiceFixture.reviewService(db.orderDao(), db, db.tradeReviewDao(),
                    new RecordingCredScorePort(), new SequenceIdGenerator());
        }
    }
}