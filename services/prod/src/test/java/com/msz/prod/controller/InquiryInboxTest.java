package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.CommerceFixture;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 8.5 验收：{@code GET /prod/inquiries} 供应商收件箱（test-plan {@code SEC-02} 数据隔离）。
 *
 * <p>覆盖：{@code supplier_id} 只取 {@code SupplierBindingResolver} 由 {@code X-User-Id}
 * 解析的结果（客户端 {@code supplierId} 不参与过滤）、只返回本人收到的询价、按
 * {@code PENDING}/{@code RESPONDED} 筛选、状态位与 {@code responded_at} 口径、无绑定 403/2002。</p>
 */
class InquiryInboxTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private CommerceFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new CommerceFixture();
        fixture.inquiries
                .seed("inq_0001", 100001L, "s_1", null, "本人询价一", null, null,
                        "PENDING", null, Instant.parse("2026-11-10T10:00:00Z"))
                .seed("inq_0002", 100001L, "s_1", "item_9301", "本人询价二", "20 袋", "3000 元以内",
                        "RESPONDED", Instant.parse("2026-11-13T09:30:00Z"),
                        Instant.parse("2026-11-12T10:00:00Z"))
                .seed("inq_0003", 100002L, "s_2", null, "他人询价三", null, null,
                        "PENDING", null, Instant.parse("2026-11-11T10:00:00Z"))
                .seed("inq_0004", 100002L, "s_2", null, "他人询价四", null, null,
                        "RESPONDED", Instant.parse("2026-11-14T09:30:00Z"),
                        Instant.parse("2026-11-09T10:00:00Z"))
                // 脏数据：PENDING 却带 responded_at —— 输出必须收敛为空
                .seed("inq_0005", 100001L, "s_1", null, "本人询价五", null, null,
                        "PENDING", Instant.parse("2026-11-20T00:00:00Z"),
                        Instant.parse("2026-11-08T10:00:00Z"));
        mvc = fixture.mockMvc();
    }

    @Test
    @DisplayName("SEC-02 只返回本人收到的询价；客户端 supplierId 不参与过滤")
    void sec02OnlyOwnInboxAndClientSupplierIdIsIgnored() throws Exception {
        JsonNode body = performGet("100001", "?page=1&pageSize=20");

        List<String> ids = ids(body);
        assertThat(ids).containsExactly("inq_0002", "inq_0001", "inq_0005");
        assertThat(body.get("data").get("total").asLong()).isEqualTo(3);
        assertThat(body.toString()).doesNotContain("inq_0003", "inq_0004", "他人询价");

        JsonNode forged = performGet("100001", "?supplierId=s_2&page=1&pageSize=20");
        assertThat(ids(forged)).containsExactly("inq_0002", "inq_0001", "inq_0005");
        assertThat(forged.toString()).doesNotContain("inq_0003", "inq_0004");
    }

    @Test
    @DisplayName("按 PENDING / RESPONDED 筛选；PENDING 不输出 respondedAt，RESPONDED 才回填")
    void statusFilterAndRespondedAtRule() throws Exception {
        JsonNode pending = performGet("100001", "?status=PENDING&page=1&pageSize=20");
        assertThat(ids(pending)).containsExactly("inq_0001", "inq_0005");
        for (JsonNode item : pending.get("data").get("list")) {
            assertThat(item.has("respondedAt"))
                    .as("PENDING 行（含库内脏值）不得输出 respondedAt")
                    .isFalse();
        }

        JsonNode responded = performGet("100001", "?status=RESPONDED&page=1&pageSize=20");
        assertThat(ids(responded)).containsExactly("inq_0002");
        assertThat(responded.get("data").get("list").get(0).get("respondedAt").asText())
                .isEqualTo("2026-11-13T09:30:00Z");
    }

    @Test
    @DisplayName("分页：total 为本人收件箱总数，跨页稳定")
    void paginationIsOwnedAndStable() throws Exception {
        JsonNode second = performGet("100001", "?page=2&pageSize=1");

        assertThat(ids(second)).containsExactly("inq_0001");
        assertThat(second.get("data").get("total").asLong()).isEqualTo(3);
        assertThat(second.get("data").get("page").asInt()).isEqualTo(2);
        assertThat(second.get("data").get("pageSize").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("无 ACTIVE 绑定（未登记 / DISABLED）→ 403 + 2002；状态枚举之外 → 400 + 1003")
    void unboundAccountsAndInvalidStatusAreRejected() throws Exception {
        assertThat(performGet("100003", "").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(performGet("100004", "").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(performGet("100001", "?status=CLOSED").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.PARAM_RANGE);
    }

    private JsonNode performGet(String accountId, String query) throws Exception {
        String response = mvc.perform(get("/prod/inquiries" + query)
                        .header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private static List<String> ids(JsonNode body) {
        return StreamSupport.stream(body.get("data").get("list").spliterator(), false)
                .map(node -> node.get("inquiryId").asText())
                .toList();
    }
}