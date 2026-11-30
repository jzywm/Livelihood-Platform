package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.query.OrderQueryService;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.OrderEventEntity;
import com.msz.trade.testsupport.InMemoryTradeDb;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * 任务 6.1 ~ 6.3 / 3.5 收尾的 HTTP 层验收：真实 controller + 真实错误出口 + 真实查询用例
 * （内存表替身），断言「HTTP 状态 + 业务码 + 响应体形状」三件事。
 *
 * <p><b>为什么必须走 HTTP</b>：spec 要求越权响应体「不含商品名与金额」、时间轴空事件仍
 * {@code 200}、金额是 JSON number 而不是字符串——这些只有经过 Jackson 序列化才证明得了。</p>
 */
@WebMvcTest(controllers = OrderQueryController.class)
@Import(OrderQueryHttpTest.Fixture.class)
@DisplayName("任务 6.1-6.3 / 3.5：查询面 HTTP 状态码与响应体形状")
class OrderQueryHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String ITEM_NAME = "小麦种子（50kg/袋）";
    private static final String AMOUNT = "128.50";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @Autowired
    private ObjectMapper objectMapper;

    private long orderIdCursor = 700_000L;
    private long eventIdCursor = 800_000L;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    // ------------------------------------------------------------------
    // 6.1 列表
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.1 买家列表 200：只回自己的单，分页字段齐全，金额为数值型")
    void buyerListReturnsOwnOrdersWithNumericAmount() throws Exception {
        OrderEntity own = seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 1, 9, 0));
        seed(OTHER, SELLER, "PAID", LocalDateTime.of(2026, 11, 2, 9, 0));

        mockMvc.perform(get("/trade/orders")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Role", "CONSUMER")
                        .header("X-Request-Id", "trace-list"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.pageSize").value(20))
                .andExpect(jsonPath("$.data.list[0].orderId").value(OrderNumbers.toApi(own.getOrderId())))
                .andExpect(jsonPath("$.data.list[0].counterpartName").value("卖家2001"))
                .andExpect(jsonPath("$.data.list[0].totalAmount").isNumber())
                .andExpect(jsonPath("$.data.list[0].status").value("PAID"));
    }

    @Test
    @DisplayName("6.1 卖家跨两个月表合并分页：total=6，第 1、3 页切片正确")
    void sellerListMergesTwoMonthsOverHttp() throws Exception {
        List<OrderEntity> orders = new ArrayList<>();
        for (int day = 1; day <= 3; day++) {
            orders.add(seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 10, day, 9, 0)));
        }
        for (int day = 1; day <= 3; day++) {
            orders.add(seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, day, 9, 0)));
        }

        mockMvc.perform(get("/trade/orders").param("page", "1").param("pageSize", "2")
                        .header("X-User-Id", Long.toString(SELLER))
                        .header("X-User-Role", "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(6))
                .andExpect(jsonPath("$.data.pageSize").value(2))
                .andExpect(jsonPath("$.data.list[0].orderId").value(OrderNumbers.toApi(orders.get(5).getOrderId())))
                .andExpect(jsonPath("$.data.list[1].orderId").value(OrderNumbers.toApi(orders.get(4).getOrderId())));

        mockMvc.perform(get("/trade/orders").param("page", "3").param("pageSize", "2")
                        .header("X-User-Id", Long.toString(SELLER))
                        .header("X-User-Role", "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.list[0].orderId").value(OrderNumbers.toApi(orders.get(1).getOrderId())))
                .andExpect(jsonPath("$.data.list[1].orderId").value(OrderNumbers.toApi(orders.get(0).getOrderId())));
    }

    @Test
    @DisplayName("6.1 非法 status → 400 + 1003（data=null）")
    void illegalStatusReturns400And1003() throws Exception {
        seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 1, 9, 0));

        mockMvc.perform(get("/trade/orders").param("status", "PENDING")
                        .header("X-User-Id", Long.toString(BUYER))
                        .header("X-User-Role", "CONSUMER"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_RANGE))
                .andExpect(jsonPath("$.data").value(nullValue()));
    }

    @Test
    @DisplayName("6.1 监管列表 → 403 + 2002（本变更未定义监管列表口径）")
    void regulatorListReturns403And2002() throws Exception {
        seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 1, 9, 0));

        mockMvc.perform(get("/trade/orders")
                        .header("X-User-Id", Long.toString(OTHER))
                        .header("X-User-Role", "REGULATOR"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()));
    }

    // ------------------------------------------------------------------
    // 6.2 详情
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.2 详情 200：order/escrow/split 三块齐全，split.status=PENDING，金额为 JSON number")
    void detailReturnsThreeBlocksWithNumericAmounts() throws Exception {
        OrderEntity order = seed(BUYER, SELLER, "PENDING_ACCEPTANCE", LocalDateTime.of(2026, 11, 1, 9, 0));

        mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(order.getOrderId()))
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.order.orderId").value(OrderNumbers.toApi(order.getOrderId())))
                .andExpect(jsonPath("$.data.order.itemName").value(ITEM_NAME))
                .andExpect(jsonPath("$.data.order.totalAmount").isNumber())
                .andExpect(jsonPath("$.data.escrow.escrowId").value(org.hamcrest.Matchers.startsWith("esc_")))
                .andExpect(jsonPath("$.data.escrow.status").value("FROZEN"))
                .andExpect(jsonPath("$.data.escrow.amount").isNumber())
                .andExpect(jsonPath("$.data.split.status").value("PENDING"))
                .andExpect(jsonPath("$.data.split.goodsAmount").value(127.21))
                .andExpect(jsonPath("$.data.split.feeAmount").value(1.29))
                .andExpect(jsonPath("$.data.split.goodsAmount").isNumber())
                .andExpect(jsonPath("$.data.split.feeAmount").isNumber())
                .andExpect(jsonPath("$.data.split.splitId").doesNotExist())
                .andExpect(jsonPath("$.data.escrow.hash").doesNotExist());
    }

    @Test
    @DisplayName("3.5 收尾 详情他人（含卖家）→ 403 + 2002，响应不含商品名/金额")
    void detailByNonBuyerReturns403And2002WithoutBusinessFields() throws Exception {
        OrderEntity order = seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 1, 9, 0));
        String orderNo = OrderNumbers.toApi(order.getOrderId());

        // 他人
        mockMvc.perform(get("/trade/orders/" + orderNo)
                        .header("X-User-Id", Long.toString(OTHER))
                        .header("X-Request-Id", "trace-detail-403"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString(ITEM_NAME))))
                .andExpect(content().string(not(containsString(AMOUNT))));

        // 卖家也不是详情可见方（Ruling 4：详情仅买家本人）
        mockMvc.perform(get("/trade/orders/" + orderNo)
                        .header("X-User-Id", Long.toString(SELLER))
                        .header("X-User-Role", "MERCHANT"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString(ITEM_NAME))))
                .andExpect(content().string(not(containsString(AMOUNT))));
    }

    @Test
    @DisplayName("6.2 未知订单 → 404 + 3006")
    void detailUnknownOrderReturns404And3006() throws Exception {
        mockMvc.perform(get("/trade/orders/O-123456789").header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(ErrorCode.OBJECT_NOT_FOUND));
    }

    // ------------------------------------------------------------------
    // 6.3 时间轴
    // ------------------------------------------------------------------

    @Test
    @DisplayName("6.3 4 条事件升序 200：status 由 event_type 派生，occurredAt 单调递增")
    void eventsReturnFourAscending() throws Exception {
        OrderEntity order = seed(BUYER, SELLER, "COMPLETED", LocalDateTime.of(2026, 11, 1, 9, 0));
        LocalDateTime base = LocalDateTime.of(2026, 11, 1, 9, 0);
        event(order, "ACCEPTED", "CONSUMER", base.plusDays(3), null);
        event(order, "SHIPPED", "MERCHANT", base.plusDays(2), "物流单号 SF1");
        event(order, "CREATED", "CONSUMER", base, null);
        event(order, "PAID", "CONSUMER", base.plusDays(1), null);

        MvcResult result = mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(order.getOrderId()) + "/events")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.orderId").value(OrderNumbers.toApi(order.getOrderId())))
                .andExpect(jsonPath("$.data.events.length()").value(4))
                .andExpect(jsonPath("$.data.events[0].status").value("PENDING_PAYMENT"))
                .andExpect(jsonPath("$.data.events[1].status").value("PAID"))
                .andExpect(jsonPath("$.data.events[2].status").value("SHIPPED"))
                .andExpect(jsonPath("$.data.events[3].status").value("COMPLETED"))
                .andExpect(jsonPath("$.data.events[2].actorRole").value("MERCHANT"))
                .andExpect(jsonPath("$.data.events[0].note").value(nullValue()))
                .andExpect(jsonPath("$.data.events[2].note").value(containsString("SF1")))
                .andReturn();

        JsonNode events = objectMapper.readTree(result.getResponse().getContentAsString())
                .get("data").get("events");
        String previous = "";
        for (JsonNode event : events) {
            String occurredAt = event.get("occurredAt").asText();
            assertThat(occurredAt).as("occurredAt 单调递增").isGreaterThan(previous);
            previous = occurredAt;
        }
    }

    @Test
    @DisplayName("6.3 无事件 → 200 + data.events 空数组（不是 404）")
    void emptyEventsReturn200WithEmptyArray() throws Exception {
        OrderEntity order = seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 1, 9, 0));

        mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(order.getOrderId()) + "/events")
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.events").isArray())
                .andExpect(jsonPath("$.data.events").isEmpty());
    }

    @Test
    @DisplayName("6.3 无关账户 → 403 + 2002（data=null）")
    void eventsByUnrelatedAccountReturn403And2002() throws Exception {
        OrderEntity order = seed(BUYER, SELLER, "PAID", LocalDateTime.of(2026, 11, 1, 9, 0));

        mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(order.getOrderId()) + "/events")
                        .header("X-User-Id", Long.toString(OTHER)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()));
    }

    @Test
    @DisplayName("查询面缺 X-User-Id → 401 + 2001（fail-closed）")
    void missingIdentityReturns401() throws Exception {
        mockMvc.perform(get("/trade/orders"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(ErrorCode.UNAUTHORIZED));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    private OrderEntity seed(long buyerId, long sellerId, String status, LocalDateTime createdAt) {
        long orderId = ++orderIdCursor;
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(buyerId);
        order.setSellerId(sellerId);
        order.setItemId(ITEM_ID);
        order.setItemName(ITEM_NAME);
        order.setBuyerName("买家" + buyerId);
        order.setSellerName("卖家" + sellerId);
        order.setQty(1);
        order.setTotalAmount(new BigDecimal(AMOUNT));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus(status);
        order.setIdemKey("http-query-seed-" + orderId);
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 500_000L);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(buyerId);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("http-query-seed-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return order;
    }

    private void event(OrderEntity order, String type, String role, LocalDateTime at, String note) {
        OrderEventEntity event = new OrderEventEntity();
        event.setEventId(++eventIdCursor);
        event.setOrderId(order.getOrderId());
        event.setEventType(type);
        event.setActorRole(role);
        event.setActorId("CONSUMER".equals(role) ? order.getBuyerId() : order.getSellerId());
        event.setNote(note);
        event.setOccurredAt(at);
        event.setCreatedAt(at);
        db.appendEvent(event);
    }

    /** 测试装配：真实查询用例 + 两个月表目录的内存库（不连库）。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class Fixture {

        @Bean
        InMemoryTradeDb inMemoryTradeDb() {
            return new InMemoryTradeDb(YearMonth.of(2026, 10), YearMonth.of(2026, 11));
        }

        @Bean
        OrderQueryService orderQueryService(InMemoryTradeDb db) {
            return new OrderQueryService(db.orderDao(), db.escrowDao(), db.orderEventDao(), db);
        }
    }
}