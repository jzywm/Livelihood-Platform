package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.inquiry.InquiryRules;
import com.msz.prod.pojo.entity.InquiryEntity;
import com.msz.prod.repository.InquiryMapper;
import com.msz.prod.support.CommerceFixture;
import com.msz.prod.support.MapperSqlProbe;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 8.4 验收：{@code POST /prod/inquiries}（test-plan {@code UT-C06} / {@code UT-C07} /
 * {@code IT-08}）。
 *
 * <p>覆盖：{@code inq_} 前缀 + {@code status=PENDING} 落 {@code inquiry} 单表；
 * {@code content} 必填且 ≤1000（超长 HTTP 400、不落库）；{@code supplierId} / {@code itemId}
 * 二选一或同时，被询价对象不存在 {@code 3006}。</p>
 */
class InquiryCreateTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private CommerceFixture fixture;

    private MapperSqlProbe probe;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new CommerceFixture();
        fixture.items.add(9301L, "s_1", "农资", "小麦种子", "128.00", "袋",
                "LISTED", "2026-11-01T00:00:00Z");
        probe = new MapperSqlProbe();
        mvc = fixture.mockMvc();
    }

    @Test
    @DisplayName("UT-C06 / IT-08 询价成功：inq_ 前缀 + PENDING 落 inquiry 单表")
    void utC06It08CreatesInquiryWithPrefixAndPendingStatus() throws Exception {
        JsonNode body = performCreate("100001", """
                {"content":"采购 20 袋，请问批量价格与到货时间"}
                """);

        assertThat(body.get("code").asInt()).isZero();
        String inquiryId = body.get("data").get("inquiryId").asText();
        assertThat(inquiryId).startsWith(InquiryRules.PREFIX).matches("^inq_\\d+$");
        assertThat(body.get("data").get("status").asText()).isEqualTo("PENDING");
        assertThat(fixture.idGenerator.tags()).contains(InquiryRules.BIZ_TAG);

        InquiryEntity row = fixture.inquiries.row(inquiryId);
        assertThat(row).isNotNull();
        assertThat(row.getAccountId()).isEqualTo(100001L);
        assertThat(row.getStatus()).isEqualTo("PENDING");
        assertThat(row.getRespondedAt()).isNull();
        assertThat(row.getSupplierId()).isNull();
        assertThat(row.getItemId()).isNull();

        String sql = probe.sql(InquiryMapper.class, "insert", row);
        assertThat(sql.toUpperCase(Locale.ROOT)).startsWith("INSERT INTO INQUIRY ");
        assertThat(sql.toUpperCase(Locale.ROOT)).doesNotContain(" UNION ").doesNotContain(" JOIN ");
    }

    @Test
    @DisplayName("UT-C06 supplierId / itemId 同时提供：两个关联字段都落库")
    void utC06SupplierAndItemCanBothBeProvided() throws Exception {
        JsonNode body = performCreate("100001", """
                {"supplierId":"s_1","itemId":"item_9301","content":"采购 20 袋",
                 "quantity":"20 袋","budget":"3000 元以内"}
                """);

        assertThat(body.get("code").asInt()).isZero();
        InquiryEntity row = fixture.inquiries.row(body.get("data").get("inquiryId").asText());
        assertThat(row.getSupplierId()).isEqualTo("s_1");
        assertThat(row.getItemId()).isEqualTo("item_9301");
        assertThat(row.getQuantity()).isEqualTo("20 袋");
        assertThat(row.getBudget()).isEqualTo("3000 元以内");
    }

    @Test
    @DisplayName("UT-C07 / IT-08 被询价对象不存在 → 3006（供应商未入驻 / 商品查无 / 编号形态非法）")
    void utC07MissingTargetsReturn3006() throws Exception {
        assertThat(performCreate("100001", """
                {"supplierId":"s_404","content":"询价内容"}
                """).get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.OBJECT_NOT_FOUND);

        assertThat(performCreate("100001", """
                {"itemId":"item_999999","content":"询价内容"}
                """).get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.OBJECT_NOT_FOUND);

        assertThat(performCreate("100001", """
                {"itemId":"abc","content":"询价内容"}
                """).get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.OBJECT_NOT_FOUND);

        assertThat(fixture.inquiries.rowCount()).isZero();
    }

    @Test
    @DisplayName("UT-C07 content 超过 1000 字 → HTTP 400 + 1003，且不落库")
    void utC07OverlongContentIsRejectedWithoutPersisting() throws Exception {
        String json = JSON.writeValueAsString(java.util.Map.of(
                "content", "询".repeat(InquiryRules.MAX_CONTENT_LENGTH + 1)));

        mvc.perform(post("/prod/inquiries")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json)
                        .header("X-User-Id", "100001"))
                .andExpect(status().isBadRequest());

        JsonNode body = performCreate("100001", json);

        assertThat(body.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.PARAM_RANGE);
        assertThat(fixture.inquiries.rowCount()).isZero();
    }

    @Test
    @DisplayName("content 缺失/空白 → HTTP 400；quantity 超过 100 字 → HTTP 400")
    void contentIsRequiredAndOptionalFieldsAreBounded() throws Exception {
        assertThat(performCreate("100001", "{}").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.PARAM_FORMAT);
        assertThat(performCreate("100001", """
                {"content":"   "}
                """).get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.PARAM_FORMAT);
        assertThat(performCreate("100001", JSON.writeValueAsString(java.util.Map.of(
                "content", "询价内容", "quantity", "量".repeat(101)))).get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.PARAM_RANGE);

        assertThat(fixture.inquiries.rowCount()).isZero();
    }

    private JsonNode performCreate(String accountId, String json) throws Exception {
        String response = mvc.perform(post("/prod/inquiries")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json)
                        .header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }
}