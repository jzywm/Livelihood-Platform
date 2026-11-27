package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.support.ReadFixture;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 6.5 验收：{@code POST /prod/assist} 采购决策辅助。
 *
 * <p>覆盖 {@code UT-C01}（信用分 ≥80 入选、<80 剔除）、{@code UT-C02}（候选不足 → insufficient +
 * notice，不硬凑）、{@code UT-C03}（非竞价排序，价格不参与加权）、{@code UT-C04}
 * （{@code trustOnly=true} 只留 trusted）。另验不按 {@code traceComplete} 过滤（候选照常输出
 * {@code traceComplete=false}）、不代定价（只展示在售价格区间）。</p>
 */
class AssistTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.credit
                .withProfile("s_1", 92.0d, new CreditDimension("资质合规", 0.3d, 95.0d))
                .withProfile("s_2", 79.0d)
                .withProfile("s_3", 80.0d)
                .withProfile("s_4", 85.0d)
                .withProfile("s_5", 88.0d);
        fixture.items
                .add(9001L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                        "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "复合肥", "135.00", "袋", "LISTED",
                        "2026-09-02T10:00:00Z")
                .add(9003L, "s_2", "农资", "低价农资", "5.00", "袋", "LISTED",
                        "2026-09-03T10:00:00Z")
                .add(9004L, "s_3", "农资", "地膜", "10.00", "卷", "LISTED",
                        "2026-09-04T10:00:00Z")
                .add(9005L, "s_4", "农资", "良种玉米", "88.88", "袋", "LISTED",
                        "2026-09-05T10:00:00Z")
                .add(9006L, "s_5", "食材", "大米", "45.00", "袋", "LISTED",
                        "2026-09-06T10:00:00Z");

        mvc = MockMvcBuilders.standaloneSetup(new AssistController(fixture.assist()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("UT-C01 信用分 ≥80 入选、<80 剔除；不按 traceComplete 过滤（恒 false 仍出候选）")
    void candidatesRequireListedAndCreditAtLeast80() throws Exception {
        JsonNode body = postJson("{\"category\":\"农资\"}");

        assertThat(supplierIds(body)).containsExactly("s_1", "s_4", "s_3");
        assertThat(supplierIds(body)).doesNotContain("s_2");
        assertThat(body.at("/data/insufficient").asBoolean()).isFalse();
        for (JsonNode candidate : body.at("/data/candidates")) {
            assertThat(candidate.path("traceComplete").asBoolean())
                    .as("C-09 后 traceComplete 恒 false，但仍须照常出候选").isFalse();
        }
        assertThat(body.at("/data/candidates/0/priceRange").asText())
                .as("价格区间只展示在售价格，不代定价").isEqualTo("¥128.00~135.00/袋");
        assertThat(body.path("data").has("notice")).isFalse();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-C03 非竞价排序：按信用分降序，最便宜的商品不因价格排到最前")
    void orderingIsNotPriceWeighted() throws Exception {
        JsonNode body = postJson("{\"category\":\"农资\"}");

        assertThat(supplierIds(body))
                .as("信用分 92 > 85 > 80；价格 10.00 的 s_3 仍排最后")
                .containsExactly("s_1", "s_4", "s_3");
        assertThat(body.at("/data/candidates/2/supplierId").asText()).isEqualTo("s_3");
        assertThat(body.at("/data/candidates/2/priceRange").asText()).isEqualTo("¥10.00/卷");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-C04 trustOnly=true 只保留 trusted（≥85），候选不足如实提示")
    void trustOnlyKeepsTrustedSuppliersOnly() throws Exception {
        JsonNode body = postJson("{\"category\":\"农资\",\"trustOnly\":true}");

        assertThat(supplierIds(body)).containsExactly("s_1", "s_4");
        assertThat(body.at("/data/insufficient").asBoolean()).isTrue();
        assertThat(body.at("/data/notice").asText()).isNotBlank();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-C02 候选不足：不足 3 名时 insufficient=true + notice；不硬凑")
    void insufficientCandidatesAreReportedHonestly() throws Exception {
        JsonNode body = postJson("{\"category\":\"食材\"}");

        assertThat(supplierIds(body)).containsExactly("s_5");
        assertThat(body.at("/data/insufficient").asBoolean()).isTrue();
        assertThat(body.at("/data/notice").asText()).isEqualTo("当前品类符合标准的在售供应商较少");
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("品类无候选：candidates=[] + insufficient=true + notice，不伪造候选")
    void emptyCategoryReturnsEmptyCandidates() throws Exception {
        JsonNode body = postJson("{\"category\":\"工业品\"}");

        assertThat(body.at("/data/candidates")).isEmpty();
        assertThat(body.at("/data/insufficient").asBoolean()).isTrue();
        assertThat(body.at("/data/notice").asText()).isNotBlank();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("请求体超长（purpose > 500）→ 400 + 1002，不进入候选收敛")
    void oversizedPurposeIsRejectedByValidation() throws Exception {
        String oversized = "x".repeat(501);
        mvc.perform(post("/prod/assist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"" + oversized + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(1002));
        fixture.assertAiUntouched();
    }

    private JsonNode postJson(String requestBody) throws Exception {
        MvcResult result = mvc.perform(post("/prod/assist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestBody))
                .andExpect(status().isOk())
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static List<String> supplierIds(JsonNode body) {
        List<String> values = new ArrayList<>();
        body.at("/data/candidates").forEach(row -> values.add(row.path("supplierId").asText()));
        return values;
    }
}