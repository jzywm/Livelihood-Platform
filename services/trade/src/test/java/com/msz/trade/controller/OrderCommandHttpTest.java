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
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.ProfileEventPort;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.testsupport.FakeOrderIdempotencyGuard;
import com.msz.trade.testsupport.InMemoryTradeDb;
import com.msz.trade.testsupport.RecordingDeliveryPort;
import com.msz.trade.testsupport.RecordingCredScorePort;
import com.msz.trade.testsupport.RecordingProfileEventPort;
import com.msz.trade.testsupport.RecordingSplitPort;
import com.msz.trade.testsupport.SequenceIdGenerator;
import com.msz.trade.testsupport.StubProdItemPort;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 任务 3.1 / 3.2 / 3.5 的 HTTP 层验收：真实 controller + 真实 {@code GlobalExceptionHandler}
 * + 真实应用层（内存表替身），断言「HTTP 状态 + 业务码 + 响应体形状」三件事。
 *
 * <p><b>为什么必须走 HTTP</b>：spec 对越权的要求是「响应体不含商品名与金额」——这是响应形状断言，
 * 只有经过 Jackson 序列化才证明得了；{@code 1001} / {@code 3008} 的 HTTP 状态也只在错误出口翻译后
 * 才可见。</p>
 *
 * <p>这里不注册 Servlet 过滤器（{@code @WebMvcTest} 切片默认不含），正好验证 controller 对
 * {@code X-User-Id} 的兜底解析与过滤器同口径；过滤器本身由
 * {@code infrastructure/auth/TrustedHeaderAuthFilterTest} 单独覆盖。</p>
 */
@WebMvcTest(controllers = OrderCommandController.class)
@Import(OrderCommandHttpTest.Fixture.class)
@DisplayName("任务 3.1/3.2/3.5：HTTP 状态码与响应体形状（真实 controller + 错误出口）")
class OrderCommandHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final String ITEM_ID_2 = "item_20260901002";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @Autowired
    private OrderCommandService service;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void cleanState() {
        // 每个用例一张干净的内存表（同一个 Spring 上下文内复用 Fixture Bean）
        db.reset();
    }

    @Test
    @DisplayName("3.1 缺 Idempotency-Key → 400 + 1001（data=null），订单表无新行")
    void createWithoutIdempotencyKeyReturns400And1001() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-Request-Id", "trace-create-1001"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_MISSING))
                .andExpect(jsonPath("$.message").value(ErrorCode.message(ErrorCode.PARAM_MISSING)))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(jsonPath("$.traceId").value("trace-create-1001"));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("3.1 同键重放 → 409 + 3008（data=null），订单数仍为 1")
    void sameKeyReplayReturns409And3008WithSingleOrder() throws Exception {
        String body = "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":2,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}";
        mockMvc.perform(json(post("/trade/orders"), body)
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-replay"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.orderId").value(org.hamcrest.Matchers.startsWith("O-")))
                .andExpect(jsonPath("$.data.escrowStatus").value("FROZEN"));

        mockMvc.perform(json(post("/trade/orders"), body)
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-replay"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value(ErrorCode.IDEMPOTENCY_CONFLICT))
                .andExpect(jsonPath("$.data").value(nullValue()));

        assertThat(db.orderCount()).as("同键重放不得产生第二单").isEqualTo(1);
        assertThat(db.escrowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("3.1 同键不同商品 → 409 + 3008，原订单不被覆盖")
    void sameKeyDifferentItemReturns409And3008() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-different"))
                .andExpect(status().isOk());

        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID_2 + "\",\"qty\":5,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-different"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value(ErrorCode.IDEMPOTENCY_CONFLICT));

        assertThat(db.orderCount()).isEqualTo(1);
        assertThat(db.selectOrder(db.selectAnyOrderId()).getItemId())
                .as("原订单不被覆盖").isEqualTo(ITEM_ID);
    }

    @Test
    @DisplayName("3.5 他人支付 → 403 + 2002，响应体不含商品名与金额")
    void payByOtherUserReturns403And2002WithoutBusinessFields() throws Exception {
        long orderId = seedOrder("PENDING_PAYMENT");

        mockMvc.perform(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/pay")
                        .header("X-User-Id", Long.toString(OTHER))
                        .header("X-Request-Id", "trace-pay-403"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString(ITEM_NAME))))
                .andExpect(content().string(not(containsString("257.00"))))
                .andExpect(content().string(not(containsString("128.50"))));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
    }

    @Test
    @DisplayName("3.5 买家对本人订单发货 → 403 + 2002，订单状态不变")
    void shipByBuyerReturns403And2002() throws Exception {
        long orderId = seedOrder("PAID");

        mockMvc.perform(json(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/ship"), "{}")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PAID");
    }

    @Test
    @DisplayName("3.5 缺 X-User-Id → 401 + 2001（fail-closed，不进入业务逻辑）")
    void missingUserIdReturns401And2001() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("Idempotency-Key", "http-no-identity"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(ErrorCode.UNAUTHORIZED))
                .andExpect(jsonPath("$.data").value(nullValue()));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("3.2 SHIPPED 支付 → 422 + 3007，状态不变")
    void payShippedOrderReturns422And3007() throws Exception {
        long orderId = seedOrder("SHIPPED");

        mockMvc.perform(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/pay")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("SHIPPED");
    }

    @Test
    @DisplayName("3.3 取消成功 → 200 + status=CLOSED，响应无库存字段")
    void cancelReturns200AndClosedWithoutStockFields() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-cancel"))
                .andExpect(status().isOk());
        long orderId = db.selectAnyOrderId();

        mockMvc.perform(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/cancel"), "it-w3-10")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.status").value("CLOSED"))
                .andExpect(jsonPath("$.data.totalAmount").value(128.50))
                .andExpect(jsonPath("$.data.stock").doesNotExist())
                .andExpect(jsonPath("$.data.restocked").doesNotExist());
    }

    @Test
    @DisplayName("3.2/3.3 支付 200 后卖家发货 200：状态依次 PAID → SHIPPED")
    void payThenShipSucceeds() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-pay-ship"))
                .andExpect(status().isOk());
        long orderId = db.selectAnyOrderId();
        String orderNo = OrderNumbers.toApi(orderId);

        mockMvc.perform(post("/trade/orders/" + orderNo + "/pay")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PAID"))
                .andExpect(jsonPath("$.data.simulated").value(true))
                .andExpect(jsonPath("$.data.paidAt").isNotEmpty());

        mockMvc.perform(json(post("/trade/orders/" + orderNo + "/ship"),
                        "{\"logisticsNo\":\"SF1234567890\",\"carrier\":\"顺丰\"}")
                        .header("X-User-Id", Long.toString(SELLER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("SHIPPED"))
                .andExpect(jsonPath("$.data.shippedAt").isNotEmpty());
    }

    @Test
    @DisplayName("GAP6 非法订单号（缺 O- 前缀/非数字）→ 404 + 3006（不是 400/500）")
    void malformedOrderIdReturns404And3006() throws Exception {
        for (String bad : List.of("abc", "P-123", "O-abc")) {
            mockMvc.perform(post("/trade/orders/" + bad + "/pay").header("X-User-Id", Long.toString(BUYER)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value(ErrorCode.OBJECT_NOT_FOUND))
                    .andExpect(jsonPath("$.data").value(nullValue()));
        }
    }

    @Test
    @DisplayName("GAP6 Idempotency-Key 超过 64 字符 → 400 + 1002，不落单")
    void idempotencyKeyTooLongReturns400And1002() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "k".repeat(65)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_FORMAT))
                .andExpect(jsonPath("$.data").value(nullValue()));
        assertThat(db.orderCount()).isZero();
    }

    @Test
    @DisplayName("GAP9 取消响应字段集合 == 契约 OrderView（OrderDetail 同形，含收货三项与配送单号共 16 字段）")
    void cancelResponseFieldsMatchContractOrderView() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-fields-cancel"))
                .andExpect(status().isOk());
        long orderId = db.selectAnyOrderId();

        MvcResult result = mockMvc.perform(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/cancel"), "it-w3-11")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(fieldNames(dataOf(result))).containsExactlyInAnyOrder(
                "orderId", "itemId", "itemName", "buyerName", "sellerName",
                "receiverName", "receiverPhone", "receiverAddress", "qty",
                "totalAmount", "feeRate", "status", "createdAt", "shippedAt", "acceptedAt",
                "deliveryOrderId");
    }

    @Test
    @DisplayName("4.1 取消缺 Idempotency-Key → 400 + 1001（data=null），订单状态不变")
    void cancelWithoutIdempotencyKeyReturns400And1001() throws Exception {
        long orderId = seedOrder("PENDING_PAYMENT");

        mockMvc.perform(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/cancel")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_MISSING))
                .andExpect(jsonPath("$.data").value(nullValue()));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
    }

    @Test
    @DisplayName("4.1 取消同键重放 → 两次 200 且响应体一致，CANCELLED 事件只有一条")
    void cancelReplayReturnsSameBodyAndSingleEvent() throws Exception {
        long orderId = seedOrder("PENDING_PAYMENT");
        String url = "/trade/orders/" + OrderNumbers.toApi(orderId) + "/cancel";

        MvcResult first = mockMvc.perform(idem(post(url), "http-cancel-replay")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andReturn();
        MvcResult second = mockMvc.perform(idem(post(url), "http-cancel-replay")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(dataOf(second)).as("同键重放必须返回首次结果（同一响应体）").isEqualTo(dataOf(first));
        assertThat(db.eventsOf(orderId)).filteredOn(e -> "CANCELLED".equals(e.getEventType()))
                .as("重放不得多写时间轴事件").hasSize(1);
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("REFUNDED");
    }

    @Test
    @DisplayName("GAP9 支付响应字段集合 == 契约 PayView（4 字段，多/少都失败）")
    void payResponseFieldsMatchContractPayView() throws Exception {
        mockMvc.perform(json(post("/trade/orders"), "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-fields-pay"))
                .andExpect(status().isOk());
        long orderId = db.selectAnyOrderId();

        MvcResult result = mockMvc.perform(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/pay")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(fieldNames(dataOf(result)))
                .containsExactlyInAnyOrder("orderId", "status", "paidAt", "simulated");
    }

    @Test
    @DisplayName("GAP9 下单/发货响应字段集合 == 契约（OrderSubmitResult 2 字段 / ShipResult 3 字段）")
    void createAndShipResponseFieldsMatchContract() throws Exception {
        MvcResult created = mockMvc.perform(json(post("/trade/orders"),
                        "{\"itemId\":\"" + ITEM_ID + "\",\"qty\":1,\"receiverName\":\"李四\",\"receiverPhone\":\"13800138000\",\"receiverAddress\":\"河北省石家庄市裕华区 XX 路 88 号\"}")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("Idempotency-Key", "http-fields-create"))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(fieldNames(dataOf(created))).containsExactlyInAnyOrder("orderId", "escrowStatus");

        long orderId = db.selectAnyOrderId();
        String orderNo = OrderNumbers.toApi(orderId);
        mockMvc.perform(post("/trade/orders/" + orderNo + "/pay").header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk());
        MvcResult shipped = mockMvc.perform(json(post("/trade/orders/" + orderNo + "/ship"), "{}")
                        .header("X-User-Id", Long.toString(SELLER)))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(fieldNames(dataOf(shipped))).containsExactlyInAnyOrder("orderId", "status", "shippedAt");
    }

    @Test
    @DisplayName("3.5 他人取消 → 403 + 2002，data=null 且响应体不含商品名与金额（与支付/发货/详情同款）")
    void cancelByOtherUserReturns403And2002WithoutBusinessFields() throws Exception {
        long orderId = seedOrder("PENDING_PAYMENT");

        mockMvc.perform(idem(post("/trade/orders/" + OrderNumbers.toApi(orderId) + "/cancel"), "it-w3-12")
                        .header("X-User-Id", Long.toString(OTHER))
                        .header("X-Request-Id", "trace-cancel-403"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(jsonPath("$.traceId").value("trace-cancel-403"))
                .andExpect(content().string(not(containsString(ITEM_NAME))))
                .andExpect(content().string(not(containsString("257.00"))))
                .andExpect(content().string(not(containsString("128.50"))));

        assertThat(db.selectOrder(orderId).getStatus()).isEqualTo("PENDING_PAYMENT");
        assertThat(db.selectEscrow(orderId).getStatus()).isEqualTo("FROZEN");
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    /** 响应体 {@code data} 节点（字段集合断言用）。 */
    private JsonNode dataOf(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("data");
    }

    /** JSON 对象的一级字段名集合（顺序无关）。 */
    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new LinkedHashSet<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder builder, String body) {
        return builder.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** 直接种一张订单（绕过下单用例），用于构造前置状态。 */
    private long seedOrder(String status) {
        long orderId = 550_000L + db.orderCount();
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 0);
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName(ITEM_NAME);
        order.setQty(2);
        order.setTotalAmount(new BigDecimal("257.00"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus(status);
        order.setIdemKey("http-seed-" + orderId);
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 1);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("http-seed-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return orderId;
    }

    /** 测试装配：真实应用层 + 内存表/端口替身（不连库、不连 Redis、不连 PROD）。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class Fixture {

        @Bean
        InMemoryTradeDb inMemoryTradeDb() {
            return new InMemoryTradeDb();
        }

        @Bean
        ProdItemPort prodItemPort() {
            return new StubProdItemPort()
                    .put(new ProdItemInfo(ITEM_ID, ITEM_NAME, new BigDecimal("128.50"),
                            "s_" + SELLER, "LISTED", "农资"))
                    .put(new ProdItemInfo(ITEM_ID_2, "复合肥（40kg/袋）", new BigDecimal("99.90"),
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