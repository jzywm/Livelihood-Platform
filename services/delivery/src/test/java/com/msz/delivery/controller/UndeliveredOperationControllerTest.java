package com.msz.delivery.controller;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.delivery.controller.support.DeliveryRequests;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * G18 / G1 验收：spec「未交付接口不伪造成功」的 HTTP 级实证。
 *
 * <p><b>被验证的行为</b>：本期只交付 4 公开 + 1 内部 operation，其余 34 个 operation 在 MVC 层
 * 没有映射。Spring 6.2 让这些请求落到静态资源兜底 {@code ResourceHttpRequestHandler}，抛
 * {@code NoResourceFoundException}（GET/HEAD 与 POST 等其它方法同一条路径，实测
 * {@code POST /delivery/quote} 亦如此）。修复前它被 {@link GlobalExceptionHandler#handleUnexpected}
 * 的兜底吞成 {@code 500 + 5000}（把「没这个接口」谎报成「服务内部错误」）；修复后必须统一是
 * {@code 404 + 3006}，且响应体只有 {@code code/message/data=null/traceId/timestamp}，
 * <b>不含任何业务数据</b>。</p>
 *
 * <p><b>为什么用切片而不是真库全上下文</b>：本用例只关心「没有 handler 时 MVC + advice 怎么回」，
 * 与库/Redis 无关；{@code @WebMvcTest} 加载真实的 DispatcherServlet、真实的静态资源兜底与真实的
 * {@code @RestControllerAdvice}，正是生产上抛出该异常的同一条路径。只装
 * {@link HealthController} 是刻意的——其余 controller 不进上下文，「未交付」即字面成立。</p>
 */
@WebMvcTest(controllers = HealthController.class)
class UndeliveredOperationControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    @DisplayName("G1 未交付 GET /delivery/quote → 404 + 3006，响应体无业务数据")
    void undeliveredQuoteOperationReturns404And3006() throws Exception {
        ResultActions result = mockMvc.perform(get("/delivery/quote"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006))
                .andExpect(jsonPath("$.message").value("对象不存在"))
                .andExpect(jsonPath("$.timestamp").isNotEmpty())
                .andExpect(content().string(containsString("\"data\":null")));

        assertNoBusinessData(result);
    }

    @Test
    @DisplayName("G1 未交付 GET /delivery/ops/overview（多段路径）→ 404 + 3006，响应体无业务数据")
    void undeliveredOpsOverviewOperationReturns404And3006() throws Exception {
        ResultActions result = mockMvc
                .perform(get("/delivery/ops/overview").header(DeliveryRequests.TRACE_ID_HEADER, "it-g1-ops"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006))
                .andExpect(jsonPath("$.traceId").value("it-g1-ops"))
                .andExpect(content().string(containsString("\"data\":null")));

        assertNoBusinessData(result);
    }

    @Test
    @DisplayName("G1 未交付 POST /delivery/quote（非 GET 形态）→ 404 + 3006，不是 405/500")
    void undeliveredPostOperationReturns404And3006() throws Exception {
        ResultActions result = mockMvc.perform(post("/delivery/quote")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"merchantId\":\"m_1\",\"address\":{\"detail\":\"x\","
                                + "\"lng\":114.511,\"lat\":38.042}}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(3006))
                .andExpect(content().string(containsString("\"data\":null")));

        assertNoBusinessData(result);
    }

    /**
     * 「不返回业务数据」的断言组：{@code data=null} 之外，响应体不得出现订单/轨迹/坐标等字段名，
     * 也不得出现 {@code 5000}（兜底码）。
     *
     * @param result 已执行过状态断言的请求结果
     * @throws Exception 断言失败时由 MockMvc 抛出
     */
    private static void assertNoBusinessData(ResultActions result) throws Exception {
        result.andExpect(content().string(not(containsString("\"orderId\""))))
                .andExpect(content().string(not(containsString("\"lng\""))))
                .andExpect(content().string(not(containsString("\"lat\""))))
                .andExpect(content().string(not(containsString("\"track\""))))
                .andExpect(content().string(not(containsString("\"riderId\""))))
                .andExpect(content().string(not(containsString("\"code\":5000"))))
                .andExpect(content().string(not(containsString("\"code\":2001"))))
                .andExpect(content().string(not(containsString("No static resource"))));
    }
}