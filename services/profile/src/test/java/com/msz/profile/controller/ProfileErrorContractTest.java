package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.domain.support.ProfileBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 统一信封与 2001 / 2002 / 3006 的控制器用例（任务 1.3）。
 *
 * <p><b>为什么用测试专用 Controller + standaloneSetup</b>：业务端点（{@code /profile/me} 等）属于
 * G2/G3，本任务不得实现；standalone 模式不起 Spring 容器却能走真实 {@code DispatcherServlet}
 * 的异常解析与 Jackson 序列化，因此「HTTP 状态 × 业务码 × 信封五键」是端到端可验的。
 * 与 CRED 的 {@code GlobalExceptionHandlerTest} 同款理由（切片测试会去装配真实 DB）。</p>
 */
class ProfileErrorContractTest {

    /** 合法 traceId（1~64 位字母/数字/点/下划线/连字符，见 {@link TraceId}）。 */
    private static final String TRACE_ID = "g1-err-5f2b9c1e";

    private static final ObjectMapper JSON = new ObjectMapper();

    private MockMvc mvc() {
        return MockMvcBuilders.standaloneSetup(new ProbeController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("成功响应带统一信封五键：code=0 / message / data / traceId / timestamp")
    void successUsesUnifiedEnvelope() throws Exception {
        MvcResult result = mvc()
                .perform(get("/probe/ok").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.OK);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.OK));
        assertThat(body.get("data").get("status").asText()).isEqualTo("ok");
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.has("timestamp")).isTrue();
        assertThat(body.get("timestamp").asText()).isNotEmpty();
    }

    /**
     * 三个必须逐条覆盖的业务码（任务 1.3）：
     * 2001 未登录 → 401；2002 越权 → 403；3006 对象不存在 → 404。
     */
    @ParameterizedTest(name = "[{index}] code={0} → HTTP {1}")
    @CsvSource({
        "2001, 401",
        "2002, 403",
        "3006, 404"
    })
    @DisplayName("2001 / 2002 / 3006 按分段映射状态，响应体为统一失败信封且 data=null")
    void mapsAuthAndNotFoundCodesWithUnifiedEnvelope(int code, int expectedStatus) throws Exception {
        MvcResult result = mvc()
                .perform(get("/probe/fail/{code}", code).header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).as("code=%d 的 HTTP 状态", code).isEqualTo(expectedStatus);

        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(code);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(code));
        assertThat(body.has("data")).as("失败信封必须显式携带 data 键").isTrue();
        assertThat(body.get("data").isNull()).as("失败信封 data 必须为 null").isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.get("timestamp").asText()).isNotEmpty();
    }

    @Test
    @DisplayName("未受控异常兜底为 500 + 5000，不泄漏内部信息")
    void unexpectedExceptionFallsBackToInternalError() throws Exception {
        MvcResult result = mvc()
                .perform(get("/probe/boom").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isInternalServerError())
                .andReturn();

        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.INTERNAL_ERROR));
        assertThat(body.get("message").asText()).doesNotContain("内部细节不得外泄");
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 测试专用端点：只用于触发异常与验证信封，不属于本服务的业务契约。 */
    @RestController
    static class ProbeController {

        @GetMapping("/probe/ok")
        public Envelope<ProbeView> ok(HttpServletRequest request) {
            return Envelope.ok(new ProbeView("ok"), ProfileRequests.traceId(request));
        }

        @GetMapping("/probe/fail/{code}")
        public void fail(@PathVariable("code") int code) {
            throw new ProfileBusinessException(code, "测试用业务异常");
        }

        @GetMapping("/probe/boom")
        public void boom() {
            throw new IllegalStateException("内部细节不得外泄");
        }
    }

    /** 测试专用视图，不作为服务契约。 */
    record ProbeView(String status) {
    }
}