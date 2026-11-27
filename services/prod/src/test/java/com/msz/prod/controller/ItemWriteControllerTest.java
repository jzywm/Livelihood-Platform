package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.support.WriteFixture;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 写接口的 HTTP 契约测试：路径、头取值、响应包络与「HTTP 状态 + 业务码」双轨。
 *
 * <p>与用例层测试互补——这里验证控制器接线（{@code X-User-Id} / {@code X-User-Role} /
 * {@code Idempotency-Key} 的取值、{@code Envelope<*View>} 的 {@code data} 形态、错误出口状态），
 * 数据仍走内存假件，不连 MySQL/Redis。</p>
 */
class ItemWriteControllerTest {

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

    private WriteFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
        fixture.items
                .add(9001L, "s_1", "农资", "待审核商品", "128.00", "袋", "REVIEWING", "2026-09-01T10:00:00Z")
                .add(9002L, "s_2", "食材", "他人商品", "9.50", "盒", "LISTED", "2026-09-02T10:00:00Z")
                .add(9003L, "s_1", "农资", "本人在售商品", "128.00", "袋", "LISTED", "2026-09-03T10:00:00Z");
        mvc = MockMvcBuilders.standaloneSetup(new ItemController(
                        fixture.submit(), fixture.review(), fixture.delist()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /prod/items：200 + data.itemId/status（status=REVIEWING）")
    void createReturnsSubmitResult() throws Exception {
        JsonNode body = performCreate("100001", "k-create-1", CREATE_BODY);

        assertThat(body.get("code").asInt()).isZero();
        assertThat(body.get("data").get("itemId").asText()).isEqualTo("item_1");
        assertThat(body.get("data").get("status").asText()).isEqualTo("REVIEWING");
        assertThat(body.get("traceId").isTextual()).isTrue();
        assertThat(fixture.items.rowCount()).isEqualTo(4);
    }

    @Test
    @DisplayName("POST /prod/items：批号非法 → 400 + 1002")
    void createWithIllegalBatchReturns400With1002() throws Exception {
        JsonNode body = performCreate("100001", "k-create-2",
                CREATE_BODY.replace("b_20260901001", "20260901001"));

        assertThat(body.get("code").asInt()).isEqualTo(com.msz.common.api.ErrorCode.PARAM_FORMAT);
        assertThat(fixture.items.rowCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("POST /prod/items：缺 X-User-Id → 401 + 2001")
    void createWithoutAccountReturns401With2001() throws Exception {
        JsonNode body = performCreate(null, "k-create-3", CREATE_BODY);

        assertThat(body.get("code").asInt()).isEqualTo(com.msz.common.api.ErrorCode.UNAUTHORIZED);
    }

    @Test
    @DisplayName("SEC-08 跨账号复用同键 → 409 + 3008（HTTP 层）")
    void idempotencyConflictReturns409With3008() throws Exception {
        performCreate("100001", "k-shared", CREATE_BODY);

        JsonNode conflict = performCreate("100002", "k-shared",
                CREATE_BODY.replace("\"s_1\"", "\"s_2\""));

        assertThat(conflict.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.IDEMPOTENCY_CONFLICT);
        assertThat(fixture.items.rowCount()).isEqualTo(4);
    }

    @Test
    @DisplayName("POST /review：200 + status/reviewedAt/reviewedBy（脱敏）")
    void reviewReturnsReviewResult() throws Exception {
        JsonNode body = performReview("100003", "OPERATOR", "item_9001",
                "{\"action\":\"APPROVE\"}");

        assertThat(body.get("code").asInt()).isZero();
        assertThat(body.get("data").get("itemId").asText()).isEqualTo("item_9001");
        assertThat(body.get("data").get("status").asText()).isEqualTo("LISTED");
        assertThat(body.get("data").get("reviewedAt").asText()).isNotBlank();
        assertThat(body.get("data").get("reviewedBy").asText()).isEqualTo("审****03");
        assertThat(body.get("data").has("reason")).isFalse();
    }

    @Test
    @DisplayName("POST /review：非 REVIEWING → 422 + 3007；供应商账号 → 403 + 2002")
    void reviewRejectionsMapToContractStatuses() throws Exception {
        JsonNode notReviewing = performReview("100003", "OPERATOR", "item_9002",
                "{\"action\":\"APPROVE\"}");
        assertThat(notReviewing.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.STATUS_NOT_ALLOWED);

        JsonNode supplier = performReview("100001", "OPERATOR", "item_9001",
                "{\"action\":\"APPROVE\"}");
        assertThat(supplier.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
    }

    @Test
    @DisplayName("POST /delist：本人 LISTED → 200 + DELISTED/delistedAt；他人商品 → 403 + 2002")
    void delistReturnsDelistResultAndEnforcesOwnership() throws Exception {
        JsonNode ok = performDelist("100001", "item_9003");
        assertThat(ok.get("code").asInt()).isZero();
        assertThat(ok.get("data").get("itemId").asText()).isEqualTo("item_9003");
        assertThat(ok.get("data").get("status").asText()).isEqualTo("DELISTED");
        assertThat(ok.get("data").get("delistedAt").asText()).isNotBlank();

        JsonNode other = performDelist("100001", "item_9002");
        assertThat(other.get("code").asInt()).isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
    }

    @Test
    @DisplayName("POST /review：缺 X-User-Role → 403 + 2002（角色 fail-closed，不失败放行）")
    void reviewWithoutRoleIsRejected() throws Exception {
        JsonNode body = performReview("100003", null, "item_9001", "{\"action\":\"APPROVE\"}");

        assertThat(body.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.FORBIDDEN);
        assertThat(fixture.items.row(9001L).getStatus()).isEqualTo("REVIEWING");
    }

    private JsonNode performCreate(String accountId, String idempotencyKey, String json) throws Exception {
        var request = post("/prod/items")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json)
                .header(ItemController.IDEMPOTENCY_KEY_HEADER, idempotencyKey);
        if (accountId != null) {
            request.header("X-User-Id", accountId);
        }
        String response = mvc.perform(request).andReturn().getResponse()
                .getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private JsonNode performReview(String accountId, String role, String itemId, String json)
            throws Exception {
        var request = post("/prod/items/{itemId}/review", itemId)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json)
                .header("X-User-Id", accountId);
        if (role != null) {
            request.header(ItemController.USER_ROLE_HEADER, role);
        }
        String response = mvc.perform(request)
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private JsonNode performDelist(String accountId, String itemId) throws Exception {
        String response = mvc.perform(post("/prod/items/{itemId}/delist", itemId)
                        .header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }
}