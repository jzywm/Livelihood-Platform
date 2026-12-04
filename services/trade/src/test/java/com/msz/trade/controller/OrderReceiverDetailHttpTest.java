package com.msz.trade.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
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
 * 任务 3.2 验收（含 Ruling G10 的 HTTP 级证据）：详情回显收货信息 + 越权隔离。
 *
 * <p><b>两个主体</b>：</p>
 * <ol>
 *   <li><b>买家本人</b>：{@code 200}，{@code data.order} 里出现提交时的收货人 / 电话 / 地址原值；</li>
 *   <li><b>非买家</b>（卖家与其他账户）：{@code 403 + 2002}，且响应体<b>按字符串</b>断言
 *       不含地址与电话的任何取值——不只是「不含字段名」，连值都不能出现（R-03）。</li>
 * </ol>
 */
@WebMvcTest(controllers = OrderQueryController.class)
@Import(OrderReceiverDetailHttpTest.Fixture.class)
@DisplayName("任务 3.2：详情收货信息回显与越权隔离（含 G10 HTTP 级证据）")
class OrderReceiverDetailHttpTest {

    private static final long BUYER = 1001L;
    private static final long SELLER = 2001L;
    private static final long OTHER = 9009L;
    private static final String ITEM_ID = "item_20260901001";
    private static final String RECEIVER_NAME = "李四";
    private static final String RECEIVER_PHONE = "13800138000";
    private static final String RECEIVER_ADDRESS = "河北省石家庄市裕华区 XX 路 88 号 3 单元 501 室";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InMemoryTradeDb db;

    @BeforeEach
    void cleanState() {
        db.reset();
    }

    @Test
    @DisplayName("3.2 买家本人查详情 → 200，收货人/电话/地址三项按原值回显")
    void buyerSeesReceiverFields() throws Exception {
        long orderId = seedOrder();

        mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(orderId))
                        .header("X-User-Id", Long.toString(BUYER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.order.receiverName").value(RECEIVER_NAME))
                .andExpect(jsonPath("$.data.order.receiverPhone").value(RECEIVER_PHONE))
                .andExpect(jsonPath("$.data.order.receiverAddress").value(RECEIVER_ADDRESS));
    }

    @Test
    @DisplayName("3.2 卖家（非买家）查详情 → 403 + 2002，响应体不含地址/电话取值与字段名")
    void sellerCannotSeeReceiverFields() throws Exception {
        long orderId = seedOrder();

        MvcResult result = mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(orderId))
                        .header("X-User-Id", Long.toString(SELLER)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(content().string(not(containsString(RECEIVER_ADDRESS))))
                .andExpect(content().string(not(containsString(RECEIVER_PHONE))))
                .andExpect(content().string(not(containsString("receiverAddress"))))
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertThat(body).doesNotContain(RECEIVER_ADDRESS).doesNotContain(RECEIVER_PHONE);
    }

    @Test
    @DisplayName("3.2 无关账户查详情 → 403 + 2002，响应体不含地址/电话取值（IDOR 隔离）")
    void strangerCannotSeeReceiverFields() throws Exception {
        long orderId = seedOrder();

        MvcResult result = mockMvc.perform(get("/trade/orders/" + OrderNumbers.toApi(orderId))
                        .header("X-User-Id", Long.toString(OTHER)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(ErrorCode.FORBIDDEN))
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertThat(body).doesNotContain(RECEIVER_ADDRESS).doesNotContain(RECEIVER_PHONE)
                .doesNotContain(RECEIVER_NAME).doesNotContain(ITEM_ID);
    }

    private long seedOrder() {
        long orderId = 610_000L;
        LocalDateTime createdAt = LocalDateTime.of(2026, 11, 20, 10, 0);
        OrderEntity order = new OrderEntity();
        order.setOrderId(orderId);
        order.setBuyerId(BUYER);
        order.setSellerId(SELLER);
        order.setItemId(ITEM_ID);
        order.setItemName("小麦种子（50kg/袋）");
        order.setBuyerName("李*店");
        order.setSellerName("XX农资");
        order.setReceiverName(RECEIVER_NAME);
        order.setReceiverPhone(RECEIVER_PHONE);
        order.setReceiverAddress(RECEIVER_ADDRESS);
        order.setQty(1);
        order.setTotalAmount(new BigDecimal("128.50"));
        order.setFeeRate(new BigDecimal("0.01"));
        order.setStatus("PENDING_ACCEPTANCE");
        order.setIdemKey("detail-receiver-seed");
        order.setCreatedAt(createdAt);
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(orderId + 500_000L);
        escrow.setOrderId(orderId);
        escrow.setBuyerId(BUYER);
        escrow.setStatus("FROZEN");
        escrow.setAmount(order.getTotalAmount());
        escrow.setHash("detail-receiver-seed-hash");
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