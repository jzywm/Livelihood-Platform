package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.support.ReadFixture;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 6.4 验收：{@code GET /prod/suppliers/{supplierId}} 供应商主页聚合。
 *
 * <p>覆盖 {@code UT-C08}：主体存在但信用维度缺项 → 200 + {@code creditDims} 为空数组、
 * {@code redblackStatus=NONE}、{@code itemCount} 照实；以及 CRED 404 时按「无信用分」返回
 * {@code creditScore=0.0} / {@code trusted=false}，不阻断。{@code qualifications} 固定 {@code []}；
 * {@code supplier_binding} 查无 → 404 + 3006；{@code trusted = creditScore>=85} 三档。</p>
 */
class SupplierProfileTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.bindings.bind(200001L, "s_1", "ACTIVE")
                .bind(200002L, "s_2", "ACTIVE")
                .bind(200003L, "s_3", "ACTIVE")
                .bind(200004L, "s_missing", "ACTIVE");
        fixture.credit
                .withProfile("s_1", 92.0d,
                        new CreditDimension("资质合规", 0.3d, 95.0d),
                        new CreditDimension("经营行为", 0.3d, 90.0d))
                .withRedBlack("s_1", RedBlackStatus.RED)
                .withProfile("s_2", 80.0d)
                .withProfile("s_3", 84.0d);

        fixture.items
                .add(9001L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                        "2026-09-01T10:00:00Z")
                .add(9002L, "s_1", "农资", "复合肥", "135.00", "袋", "LISTED",
                        "2026-09-02T10:00:00Z")
                .add(9003L, "s_1", "农资", "审核中", "1.00", "袋", "REVIEWING",
                        "2026-09-03T10:00:00Z")
                .add(9101L, "s_2", "食材", "土鸡蛋", "9.50", "盒", "LISTED",
                        "2026-09-04T10:00:00Z")
                .add(9201L, "s_3", "食材", "大米", "45.00", "袋", "LISTED",
                        "2026-09-05T10:00:00Z")
                .add(9301L, "s_missing", "食材", "杂粮", "30.00", "袋", "LISTED",
                        "2026-09-06T10:00:00Z");

        mvc = MockMvcBuilders.standaloneSetup(new SupplierController(fixture.supplierProfile()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("供应商主页：画像 + 信用维度 + qualifications=[] + 在售商品；trusted 按 ≥85 派生")
    void profileAggregatesCreditAndListedItems() throws Exception {
        MvcResult result = mvc.perform(get("/prod/suppliers/s_1"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        JsonNode profile = body.at("/data/supplierProfile");

        assertThat(profile.path("supplierId").asText()).isEqualTo("s_1");
        assertThat(profile.path("name").asText()).isNotBlank();
        assertThat(profile.path("category").asText()).isEqualTo("农资");
        assertThat(profile.path("creditScore").asDouble()).isEqualTo(92.0d);
        assertThat(profile.path("trusted").asBoolean()).isTrue();
        assertThat(profile.path("redblackStatus").asText()).isEqualTo("RED");
        assertThat(profile.path("itemCount").asInt()).as("只数 LISTED").isEqualTo(2);
        assertThat(body.at("/data/creditDims")).hasSize(2);
        assertThat(body.at("/data/creditDims/0/name").asText()).isEqualTo("资质合规");
        assertThat(body.at("/data/qualifications").isArray())
                .as("C-09 后无资质权威源，固定空数组").isTrue();
        assertThat(body.at("/data/qualifications")).isEmpty();
        assertThat(body.at("/data/items")).hasSize(2);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("80 / 84 分不授予 trusted；无红黑榜记录映射 NONE")
    void trustedIsDerivedFromCreditThreshold() throws Exception {
        JsonNode at80 = getJson("/prod/suppliers/s_2");
        assertThat(at80.at("/data/supplierProfile/trusted").asBoolean()).isFalse();
        assertThat(at80.at("/data/supplierProfile/redblackStatus").asText()).isEqualTo("NONE");

        JsonNode at84 = getJson("/prod/suppliers/s_3");
        assertThat(at84.at("/data/supplierProfile/trusted").asBoolean()).isFalse();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("UT-C08 信用分缺失（CRED 404）：200 + creditScore=0.0 + trusted=false + creditDims=[]，不阻断")
    void missingCreditReturnsNoScoreWithoutBlocking() throws Exception {
        JsonNode body = getJson("/prod/suppliers/s_missing");

        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/supplierProfile/creditScore").asDouble()).isZero();
        assertThat(body.at("/data/supplierProfile/trusted").asBoolean()).isFalse();
        assertThat(body.at("/data/creditDims")).isEmpty();
        assertThat(body.at("/data/items")).hasSize(1);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("supplier_binding 查无 → 404 + 3006（契约该 operation 只声明 404）")
    void unknownSupplierIsNotFound() throws Exception {
        MvcResult result = mvc.perform(get("/prod/suppliers/s_unknown"))
                .andExpect(status().isNotFound())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(body.path("code").asInt()).isEqualTo(3006);
        assertThat(body.path("data").isNull()).isTrue();
        fixture.assertAiUntouched();
    }

    private JsonNode getJson(String path) throws Exception {
        MvcResult result = mvc.perform(get(path))
                .andExpect(status().isOk())
                .andReturn();
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}