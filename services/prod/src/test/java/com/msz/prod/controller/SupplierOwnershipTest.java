package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 4.2 验收：五处调用面接入供应商归属解析链（test-plan {@code SEC-01} 水平越权）。
 *
 * <p>覆盖 {@code POST /prod/items}、{@code GET /prod/items/mine}、
 * {@code POST /prod/items/{itemId}/delist}、{@code POST /prod/items/{itemId}/review}、
 * {@code GET /prod/inquiries}：无绑定或请求体/路径 {@code supplierId} 与解析值不一致一律
 * HTTP 403 + 2002；收件箱不接收客户端 {@code supplierId}；{@code item.supplier_id} 只写解析值。</p>
 */
class SupplierOwnershipTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String CREATE_BODY = """
            {
              "supplierId": "s_1",
              "category": "农资",
              "batchId": "b_20260901001",
              "reportKeys": ["oss/report-1.pdf"],
              "name": "小麦种子",
              "spec": "50kg/袋",
              "price": "128.00",
              "unit": "袋",
              "imageKeys": ["oss/img-1.jpg"]
            }
            """;

    private CommerceFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new CommerceFixture();
        fixture.items
                .add(9001L, "s_1", "农资", "待审核商品", "128.00", "袋", "REVIEWING",
                        "2026-09-01T10:00:00Z")
                .add(9002L, "s_2", "食材", "他人商品", "9.50", "盒", "LISTED",
                        "2026-09-02T10:00:00Z")
                .add(9003L, "s_1", "农资", "本人在售商品", "128.00", "袋", "LISTED",
                        "2026-09-03T10:00:00Z");
        fixture.inquiries
                .seed("inq_s1", 100001L, "s_1", null, "给 s_1 的询价", null, null,
                        "PENDING", null, Instant.parse("2026-11-10T10:00:00Z"))
                .seed("inq_s2", 100002L, "s_2", null, "给 s_2 的询价", null, null,
                        "PENDING", null, Instant.parse("2026-11-11T10:00:00Z"));
        mvc = fixture.mockMvc();
    }

    @Test
    @DisplayName("SEC-01 上架：无绑定 / 请求体 supplierId 与解析值不一致 → 403 + 2002；一致才落解析值")
    void createUsesResolvedSupplierOnly() throws Exception {
        assertThat(performCreate("100003", "k-unbound", CREATE_BODY).get("code").asInt())
                .as("未登记账号上架 → 403 + 2002")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        mvc.perform(post("/prod/items")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(CREATE_BODY)
                        .header("X-User-Id", "100003")
                        .header(ItemController.IDEMPOTENCY_KEY_HEADER, "k-unbound-status"))
                .andExpect(status().isForbidden());
        assertThat(performCreate("100001", "k-mismatch",
                CREATE_BODY.replace("\"s_1\"", "\"s_2\"")).get("code").asInt())
                .as("伪造他人 supplierId → 403 + 2002")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(performCreate("100001", "k-blank",
                CREATE_BODY.replace("\"s_1\"", "\"\"")).get("code").asInt())
                .as("请求体缺 supplierId 不能绕过归属校验")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(fixture.items.rowCount()).as("被拒绝的上架不落库").isEqualTo(3);

        JsonNode ok = performCreate("100001", "k-ok", CREATE_BODY);
        assertThat(ok.get("code").asInt()).isZero();
        long itemId = Long.parseLong(ok.get("data").get("itemId").asText().substring("item_".length()));
        assertThat(fixture.items.row(itemId).getSupplierId())
                .as("item.supplier_id 只写解析值")
                .isEqualTo("s_1");
    }

    @Test
    @DisplayName("SEC-01 我的商品：无绑定 / 伪造 supplierId → 403 + 2002，过滤值只取解析值")
    void mineUsesResolvedSupplierOnly() throws Exception {
        assertThat(performGet("/prod/items/mine", "100003").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(performGet("/prod/items/mine?supplierId=s_2", "100001").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);

        JsonNode ok = performGet("/prod/items/mine?supplierId=s_1", "100001");
        assertThat(ok.get("code").asInt()).isZero();
        assertThat(StreamSupport.stream(ok.get("data").get("list").spliterator(), false)
                .map(node -> node.get("itemId").asText())
                .toList()).containsExactlyInAnyOrder("item_9001", "item_9003");
    }

    @Test
    @DisplayName("SEC-01 下架：他人商品 / 未绑定账号 → 403 + 2002，商品状态不变")
    void delistUsesResolvedSupplierOnly() throws Exception {
        assertThat(performPost("/prod/items/item_9002/delist", "100001").get("code").asInt())
                .as("下架他人商品 → 403 + 2002")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(performPost("/prod/items/item_9001/delist", "100003").get("code").asInt())
                .as("未登记账号下架 → 403 + 2002")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(fixture.items.row(9002L).getStatus()).isEqualTo("LISTED");
        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("REVIEWING");

        JsonNode ok = performPost("/prod/items/item_9003/delist", "100001");
        assertThat(ok.get("code").asInt()).isZero();
        assertThat(fixture.items.row(9003L).getStatus()).isEqualTo("DELISTED");
    }

    @Test
    @DisplayName("SEC-01 审核：缺角色头 / 供应商账号 → 403 + 2002；平台角色 + 非供应商才放行")
    void reviewRequiresPlatformRoleAndNonSupplierAccount() throws Exception {
        assertThat(performReview("100003", null, "item_9001").get("code").asInt())
                .as("缺 X-User-Role → 403 + 2002（fail-closed）")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("REVIEWING");

        assertThat(performReview("100001", "OPERATOR", "item_9002").get("code").asInt())
                .as("供应商账号不得审核 → 403 + 2002")
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(fixture.items.row(9002L).getStatus()).isEqualTo("LISTED");

        JsonNode ok = performReview("100003", "OPERATOR", "item_9001");
        assertThat(ok.get("code").asInt()).isZero();
        assertThat(ok.get("data").get("status").asText()).isEqualTo("LISTED");
    }

    @Test
    @DisplayName("SEC-01 收件箱：未绑定 403 + 2002；客户端 supplierId 不参与过滤")
    void inboxUsesResolvedSupplierOnly() throws Exception {
        assertThat(performGet("/prod/inquiries", "100003").get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);

        JsonNode own = performGet("/prod/inquiries?supplierId=s_2", "100001");
        assertThat(own.get("code").asInt()).isZero();
        assertThat(inquiryIds(own)).containsExactly("inq_s1");

        JsonNode other = performGet("/prod/inquiries?supplierId=s_1", "100002");
        assertThat(inquiryIds(other)).containsExactly("inq_s2");
    }

    // ── 工具 ────────────────────────────────────────────────────────────────

    private JsonNode performCreate(String accountId, String idempotencyKey, String json)
            throws Exception {
        String response = mvc.perform(post("/prod/items")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json)
                        .header("X-User-Id", accountId)
                        .header(ItemController.IDEMPOTENCY_KEY_HEADER, idempotencyKey))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private JsonNode performGet(String path, String accountId) throws Exception {
        String response = mvc.perform(get(path).header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private JsonNode performPost(String path, String accountId) throws Exception {
        String response = mvc.perform(post(path).header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private JsonNode performReview(String accountId, String role, String itemId) throws Exception {
        var request = post("/prod/items/{itemId}/review", itemId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"action\":\"APPROVE\"}")
                .header("X-User-Id", accountId);
        if (role != null) {
            request.header(ItemController.USER_ROLE_HEADER, role);
        }
        String response = mvc.perform(request)
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private static List<String> inquiryIds(JsonNode body) {
        return StreamSupport.stream(body.get("data").get("list").spliterator(), false)
                .map(node -> node.get("inquiryId").asText())
                .toList();
    }
}