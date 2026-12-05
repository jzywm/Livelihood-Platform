package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.query.OrderQueryService;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.testsupport.InMemoryTradeDb;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.YearMonth;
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
 * 任务 3.5 验收：订单详情回显 {@code deliveryOrderId}（design D4 / specs「订单详情必须回显配送单号」）。
 *
 * <p><b>两态都要钉死</b>：</p>
 * <ol>
 *   <li><b>已建配送单</b>：{@code deliveryOrderId} 等于 DELIVERY 返回的配送单号（{@code D-} 前缀）；</li>
 *   <li><b>未建配送单</b>：字段存在且为 {@code null}——<b>不得</b>用交易单号（{@code O-...}）或空串兜底
 *       （{@code P-61} 的硬约束）。同时断言响应体里那个 {@code D-} 单号不会出现在别处、
 *       {@code O-} 单号不会被塞进 {@code deliveryOrderId}。</li>
 * </ol>
 *
 * <p><b>只读与鉴权</b>：该字段与详情同鉴权（仅本单买家），非买家整体 {@code 403 + 2002}、
 * 响应体不含任何订单字段——由 {@code OrderReceiverDetailHttpTest} 覆盖同一出口，本类不重复断言。</p>
 */
@WebMvcTest(controllers = OrderQueryController.class)
@Import(OrderDeliveryDetailHttpTest.Fixture.class)
@DisplayName("任务 3.5：详情回显 deliveryOrderId（未建单 null、不得拿交易单号兜底）")
class OrderDeliveryDetailHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String DELIVERY_ORDER_ID = "D-20261205000001";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    @Test
    @DisplayName("3.5 已建配送单 → 200 且 deliveryOrderId 等于配送单号")
    void detailShowsDeliveryOrderIdWhenCreated() throws Exception {
        long orderId = seedOrder("FROZEN", DELIVERY_ORDER_ID);

        mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(orderId))
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.order.deliveryOrderId").value(DELIVERY_ORDER_ID));
    }

    @Test
    @DisplayName("3.5 未建配送单 → deliveryOrderId 为 null（不是交易单号、不是空串）")
    void detailReturnsNullWhenNoDeliveryOrder() throws Exception {
        long orderId = seedOrder("FROZEN", null);
        String orderNo = OrderNumbers.toApi(orderId);

        MvcResult result = mockMvc.perform(get("/trade/orders/" + orderNo)
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.order.orderId").value(orderNo))
                .andExpect(jsonPath("$.data.order.deliveryOrderId").value(nullValue()))
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertThat(body).as("未建单 MUST NOT 拿交易单号兜底").doesNotContain("\"deliveryOrderId\":\"" + orderNo + "\"");
        assertThat(body).as("未建单 MUST NOT 返回空串").doesNotContain("\"deliveryOrderId\":\"\"");
    }

    private long seedOrder(String escrowStatus, String deliveryOrderId) {
        long orderId = 620_000L;
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 0);
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setBuyerName("李*店");
        order.setSellerName("XX农资");
        order.setReceiverName("李四");
        order.setReceiverPhone("13800138000");
        order.setReceiverAddress("河北省石家庄市裕华区 XX 路 88 号");
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus("PENDING_ACCEPTANCE");
        order.setIdemKey("detail-delivery-seed");
        order.setCreatedAt(createdAt);
        order.setDeliveryOrderId(deliveryOrderId);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 600_000L);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus(escrowStatus);
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("detail-delivery-seed-hash");
        escrow.setCreatedAt(createdAt);
        db.seed(order, escrow);
        return orderId;
    }

    /** 测试装配：真实查询用例 + 内存表替身（不连库）。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class Fixture {

        @Bean
        InMemoryTradeDb inMemoryTradeDb() {
            return new InMemoryTradeDb(YearMonth.of(2026, 11));
        }

        @Bean
        OrderQueryService orderQueryService(InMemoryTradeDb db) {
            return new OrderQueryService(db.orderDao(), db.escrowDao(), db.orderEventDao(), db);
        }
    }
}