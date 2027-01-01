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
 * 任务 4.1 验收：{@code GET /prod/suppliers/mine}。
 *
 * <p>覆盖 ACTIVE 绑定 → 200 + {@code supplierId}；无绑定行 / 仅 DISABLED → {@code 403 + 2002}；
 * 缺 {@code X-User-Id} → {@code 401 + 2001}；只读（不新建、不改写绑定行）；且字面量 {@code /mine}
 * 不被 {@code /{supplierId}} 详情路由截获。</p>
 */
class SupplierMineTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private ReadFixture fixture;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new ReadFixture();
        fixture.bindings.bind(300001L, "s_1", "ACTIVE")
                .bind(300003L, "s_3", "DISABLED");
        mvc = MockMvcBuilders.standaloneSetup(
                        new SupplierController(fixture.supplierProfile(), fixture.supplierMine()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("ACTIVE 绑定 → 200 + {supplierId}，且只读不写绑定行")
    void activeBindingReturnsSupplierIdAndStaysReadOnly() throws Exception {
        int rowsBefore = fixture.bindings.rowCount();
        int insertsBefore = fixture.bindings.insertCalls();
        int duplicateInsertsBefore = fixture.bindings.duplicateInsertCalls();

        MvcResult result = mvc.perform(get("/prod/suppliers/mine")
                        .header("X-User-Id", "300001"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.at("/data/supplierId").asText()).isEqualTo("s_1");
        assertThat(body.at("/data").size()).as("响应 data 只含契约 SupplierMineResult 字段").isEqualTo(1);
        assertThat(fixture.bindings.rowCount()).isEqualTo(rowsBefore);
        assertThat(fixture.bindings.insertCalls()).isEqualTo(insertsBefore);
        assertThat(fixture.bindings.duplicateInsertCalls()).isEqualTo(duplicateInsertsBefore);
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("无绑定行 → 403 + 2002，不自动建行")
    void unboundAccountIsForbidden() throws Exception {
        int rowsBefore = fixture.bindings.rowCount();

        MvcResult result = mvc.perform(get("/prod/suppliers/mine")
                        .header("X-User-Id", "300002"))
                .andExpect(status().isForbidden())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(body.path("code").asInt()).isEqualTo(2002);
        assertThat(body.path("data").isNull()).isTrue();
        assertThat(fixture.bindings.rowCount()).isEqualTo(rowsBefore);
        assertThat(fixture.bindings.insertCalls()).isZero();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("仅 DISABLED 绑定 → 403 + 2002（解绑视同未绑定），不自动改状态")
    void disabledOnlyBindingIsForbidden() throws Exception {
        MvcResult result = mvc.perform(get("/prod/suppliers/mine")
                        .header("X-User-Id", "300003"))
                .andExpect(status().isForbidden())
                .andReturn();
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));

        assertThat(body.path("code").asInt()).isEqualTo(2002);
        assertThat(fixture.bindings.supplierIdOf(300003L)).isEqualTo("s_3");
        assertThat(fixture.bindings.rowCount()).isEqualTo(2);
        assertThat(fixture.bindings.insertCalls()).isZero();
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("缺 X-User-Id → 401 + 2001")
    void missingAccountHeaderIsUnauthorized() throws Exception {
        mvc.perform(get("/prod/suppliers/mine"))
                .andExpect(status().isUnauthorized())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(2001));
        fixture.assertAiUntouched();
    }

    @Test
    @DisplayName("X-User-Id 非数字 → 400 + 1002")
    void malformedAccountHeaderIsRejected() throws Exception {
        mvc.perform(get("/prod/suppliers/mine").header("X-User-Id", "not-a-number"))
                .andExpect(status().isBadRequest())
                .andExpect(result -> assertThat(JSON.readTree(
                                result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                        .path("code").asInt()).isEqualTo(1002));
        fixture.assertAiUntouched();
    }
}
