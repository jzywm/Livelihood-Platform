package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.ReadFixture;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 6.3 验收：{@code GET /prod/items/{itemId}} 的详情聚合。
 *
 * <p>覆盖 {@code UT-A12}：{@code item} + {@code supplierProfile}，含 {@code batchId}
 * （存量值、不校验存在性）/ {@code reportKeys} / {@code creditScore}；{@code traceCode} /
 * {@code riskNotice} 无数据源时省略；商品不存在 → 404 + 3006。另验 CRED 无记录时按
 * 「无信用分」返回 200（{@code creditScore=0.0}、{@code trusted=false}），不阻断详情。</p>
 */
class ItemDetailTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        // 供应商号 → CRED 主体号的换算是推断拼接（"m_" + accountId），已被 P-66 取证判为不符，
        // 故链路上不再有任何权威映射：s_ 开头的供应商号一律「未解析」→ 按无信用分降级
        // （creditScore = 0 / trusted = false）。这里仍登记一条生效绑定，用于证明
        // 「即便绑定了账户，也不会拿账户号拼主体号去查」。
        fixture.bindings.bind(500001L, "s_1", "ACTIVE");
        // 打一条「万一真被拼出来」的画像：若实现偷偷拼接，下面的断言会由 0 变成 92 而失败。
        fixture.credit.withProfile("m_500001", 92.0d);
        fixture.items
                .add(9001L, "s_1", "农资", "小麦种子（50kg/袋）", "128.00", "袋", "LISTED",
                        "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "同供应商在售商品", "66.00", "袋", "LISTED",
                        "2026-09-02T10:00:00Z")
                .add(9003L, "s_1", "农资", "审核中商品", "1.00", "袋", "REVIEWING",
                        "2026-09-03T10:00:00Z")
                .add(9007L, "s_unknown", "农资", "无信用记录供应商商品", "20.00", "袋", "LISTED",
                        "2026-09-04T10:00:00Z")
                .details(9001L, "b_20260901001", "50kg/袋",
                        "[\"oss://seed-1.jpg\",\"oss://seed-2.jpg\"]",
                        "[\"oss://report.pdf\",{\"key\":\"oss://report-2.pdf\",\"expiredAt\":\"2027-01-01\"}]");

        ItemReadController controller = new ItemReadController(
                fixture.marketSearch(), fixture.myItem(), fixture.itemDetail(), fixture.itemReviewTasks());
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("UT-A12 详情聚合：item + supplierProfile，batchId/reportKeys/creditScore 齐全")
    void detailAggregatesItemAndSupplierProfile() throws Exception {
        MvcResult result = mvc.perform(get("/prod/items/item_9001"))
                .andExpect(status().isOk())
                .andReturn();
        String raw = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode body = JSON.readTree(raw);
        JsonNode item = body.at("/data/item");

        assertThat(body.path("code").asInt()).isZero();
        assertThat(item.path("itemId").asText()).isEqualTo("item_9001");
        assertThat(item.path("batchId").asText())
                .as("batchId 取 item 存量，不校验存在性").isEqualTo("b_20260901001");
        assertThat(item.path("reportKeys")).hasSize(2);
        assertThat(item.path("reportKeys").get(1).asText())
                .as("对象元素降为对象键（契约 reportKeys 只声明字符串数组）")
                .isEqualTo("oss://report-2.pdf");
        assertThat(item.path("images")).hasSize(2);
        assertThat(item.path("price").asText()).isEqualTo("128.00");
        assertThat(item.path("creditScore").asDouble())
                .as("供应商号无权威主体号 → 按无信用分降级为 0，不把账户号拼成 m_ 去查（P-66）")
                .isZero();
        assertThat(item.path("creditScore").isNumber()).as("creditScore 字段必须始终存在").isTrue();
        assertThat(body.at("/data/supplierProfile/supplierId").asText()).isEqualTo("s_1");
        assertThat(body.at("/data/supplierProfile/trusted").asBoolean())
                .as("trusted = creditScore >= 85，无信用分自然为 false").isFalse();
        assertThat(body.at("/data/supplierProfile/itemCount").asInt())
                .as("itemCount 只数 LISTED").isEqualTo(2);
        assertThat(raw)
                .as("traceCode / riskNotice 无数据源时省略，不以 null 占位")
                .doesNotContain("traceCode", "riskNotice");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("商品不存在 → 404 + 3006")
    void missingItemIsNotFound() throws Exception {
        assertNotFound("/prod/items/item_9999");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("itemId 形态非法 → 404 + 3006（不落 500）")
    void malformedItemIdIsNotFound() throws Exception {
        assertNotFound("/prod/items/item_abc");
        assertNotFound("/prod/items/20260901");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("CRED 无该主体记录：详情仍 200，creditScore=0.0、trusted=false，不阻断")
    void missingCreditDoesNotBlockDetail() throws Exception {
        JsonNode body = getJson("/prod/items/item_9007");

        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/item/creditScore").asDouble()).isZero();
        assertThat(body.at("/data/supplierProfile/creditScore").asDouble()).isZero();
        assertThat(body.at("/data/supplierProfile/trusted").asBoolean()).isFalse();
        fixture.assertAiUntouched();
    }

    private void assertNotFound(String path) throws Exception {
        MvcResult result = mvc.perform(get(path))
                .andExpect(status().isNotFound())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(3006);
        assertThat(body.path("data").isNull()).isTrue();
    }

    private JsonNode getJson(String path) throws Exception {
        MvcResult result = mvc.perform(get(path))
                .andExpect(status().isOk())
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}
