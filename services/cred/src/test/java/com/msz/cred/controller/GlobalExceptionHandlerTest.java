package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.domain.support.CredBusinessException;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.Map;
import org.apache.ibatis.exceptions.PersistenceException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code controller/GlobalExceptionHandler}（任务 7.1 / design D13）的映射与信封口径。
 *
 * <p><b>为什么不用 {@code @WebMvcTest}</b>：CRED 的 {@code @SpringBootApplication} 依赖真实
 * Hikari / Flyway / Lettuce 与 {@code CRED_CRYPTO_KEY} / {@code CRED_HMAC_KEY}（design D5：缺密钥启动即失败），
 * 切片测试会去装配 {@code CredConfiguration} 而必须连真实 MySQL / Redis——与 spec「测试 MUST NOT 依赖
 * 真实 MySQL / Redis 才能通过」相悖。故本组用 <b>{@link MockMvcBuilders#standaloneSetup} +
 * {@code setControllerAdvice}</b>：不起 Spring 容器，但走真实 {@code DispatcherServlet} 的异常解析
 * （{@code @ExceptionHandler} 选择顺序、{@code ResponseEntity} 状态写回）与真实 Jackson 序列化，
 * 因此 6 个分段的 HTTP 状态与响应体结构都是端到端可验的。</p>
 *
 * <p>覆盖：6 个分段逐条（1xxx / 2001 / 2002 / 2003 / 3006 / 其余 3xxx / 4xxx / 5xxx）、
 * {@code data == null}、{@code code} 与入参一致、{@code traceId} 只读不生成、
 * {@code DuplicateKeyException → 3008}、{@code DataAccessException → 5001}；
 * R-10 追加：未受控异常 → 500 + 5000（不泄漏内部细节）、缺必填参数 / 类型不匹配 → 400 + 1001、
 * 非法 JSON body → 400 + 1002。</p>
 */
class GlobalExceptionHandlerTest {

    /** 合法 traceId（1~64 位字母/数字/点/下划线/连字符，见 {@link TraceId}）。 */
    private static final String TRACE_ID = "5f2b9c1e-7a4d_4e8b.9a11";

    private static final ObjectMapper JSON = new ObjectMapper();

    /**
     * 6 个分段逐条点检（design D13 映射矩阵）：
     * 1xxx → 400；2001 → 401；2002 / 2003 → 403；3006 → 404；其余 3xxx → 422；4xxx → 502；5xxx → 500。
     * 每个分段至少一条，段内锚点（2001 / 3006）与两个 2002/2003 码分别单列。
     */
    @ParameterizedTest(name = "[{index}] code={0} → HTTP {1}")
    @CsvSource({
        "1001, 400",
        "2001, 401",
        "2002, 403",
        "2003, 403",
        "3006, 404",
        "3007, 422",
        "3010, 422",
        "4003, 502",
        "5001, 500"
    })
    @DisplayName("业务码按 6 个分段映射 HTTP 状态，响应体统一信封且 data=null")
    void mapsBusinessCodeToSegmentStatusWithUnifiedEnvelope(int code, int expectedStatus) throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/business/{code}", code).header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).as("code=%d 的 HTTP 状态", code).isEqualTo(expectedStatus);

        JsonNode body = json(result);
        // 业务码与入参一致（不是兜底 5000，也不是被改写）
        assertThat(body.get("code").asInt()).isEqualTo(code);
        // 失败信封 message 取 ErrorCode 默认口径，异常自带 message 只进日志
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(code));
        // data 显式存在且为 null（spec 场景「失败响应带统一错误码」）
        assertThat(body.has("data")).as("错误信封必须显式携带 data 键").isTrue();
        assertThat(body.get("data").isNull()).as("错误信封 data 必须为 null").isTrue();
        assertThat(body.get("timestamp").asText()).isNotBlank();
        // traceId 来自请求头 X-Request-Id，原样透传
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        // 响应体不含异常内部措辞以外的东西：只有 5 个键
        assertThat(body.size()).isEqualTo(5);
    }

    @Test
    @DisplayName("spec 场景：不存在的对象（3006）→ HTTP 404 且 code=3006、data=null")
    void notFoundObjectReturns404WithCode3006() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/business/{code}", ErrorCode.OBJECT_NOT_FOUND)
                        .header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(404);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(3006);
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
    }

    @Test
    @DisplayName("缺少 X-Request-Id：不生成 traceId、不抛异常，traceId 为空串（TraceId.ABSENT）")
    void missingTraceIdIsNotGenerated() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/business/{code}", ErrorCode.OBJECT_NOT_FOUND))
                .andReturn();

        // 仍然按分段映射（未生成标识不影响错误响应）
        assertThat(result.getResponse().getStatus()).isEqualTo(404);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(body.get("traceId").isTextual()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TraceId.ABSENT);
        assertThat(body.get("traceId").asText()).isEmpty();
    }

    @Test
    @DisplayName("非法 X-Request-Id：同样不生成、不拒绝，traceId 为空串")
    void malformedTraceIdIsNotGenerated() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/business/{code}", ErrorCode.FORBIDDEN)
                        .header(TraceId.HEADER_NAME, "bad id!"))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(403);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(body.get("traceId").asText()).isEqualTo(TraceId.ABSENT);
    }

    @Test
    @DisplayName("DuplicateKeyException → 422 + 3008（不得被 DataAccessException 的 5001 吞掉）")
    void duplicateKeyBecomesIdempotencyConflict() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/duplicate-key").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(422);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.IDEMPOTENCY_CONFLICT);
        assertThat(body.get("code").asInt()).isEqualTo(3008);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(3008));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
    }

    @Test
    @DisplayName("DataAccessException（非唯一键冲突）→ 500 + 5001")
    void dataAccessBecomesDbError() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/data-access").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(500);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(body.get("code").asInt()).isEqualTo(5001);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(5001));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
    }

    @Test
    @DisplayName("MyBatis PersistenceException（真实链路 SQL 失败）→ 500 + 5001，响应体不含 SQL / 异常 message")
    void persistenceExceptionBecomesDbErrorWithoutLeakingSql() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/persistence").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(500);
        String raw = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode body = JSON.readTree(raw);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(body.get("code").asInt()).isEqualTo(5001);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(5001));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.size()).isEqualTo(5);
        // R-10 不放松：异常 message、cause message、SQL 片段都不得出现在响应体
        assertThat(raw).doesNotContain("boom");
        assertThat(raw).doesNotContain("SQLException");
        assertThat(raw).doesNotContain("PersistenceException");
        assertThat(raw).doesNotContain("SELECT");
        assertThat(raw).doesNotContain("OFFSET -200");
    }

    @Test
    @DisplayName("裸 SQLException（不经 MyBatis 包装）→ 500 + 5001，同一 DB_ERROR 口径")
    void sqlExceptionBecomesDbError() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/sql").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(500);
        String raw = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode body = JSON.readTree(raw);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.DB_ERROR);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(5001));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.size()).isEqualTo(5);
        assertThat(raw).doesNotContain("boom");
        assertThat(raw).doesNotContain("SQLException");
    }

    @Test
    @DisplayName("兜底：未受控 RuntimeException → 500 + 5000，响应体不含异常 message / 堆栈")
    void unexpectedExceptionBecomesInternalErrorWithoutLeakingDetails() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/unexpected").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(500);
        String raw = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode body = JSON.readTree(raw);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(body.get("code").asInt()).isEqualTo(5000);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(5000));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.size()).isEqualTo(5);
        // 内部细节只进日志：响应体不得出现异常 message、异常类名或堆栈片段
        assertThat(raw).doesNotContain("jdbc:mysql://10.0.0.9:3306");
        assertThat(raw).doesNotContain("password=secret");
        assertThat(raw).doesNotContain("IllegalStateException");
        assertThat(raw).doesNotContain("GlobalExceptionHandlerTest");
    }

    @Test
    @DisplayName("缺必填查询参数 → 400 + 1001（统一信封）")
    void missingRequiredParameterBecomesParamMissing() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/required").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.PARAM_MISSING);
        assertThat(body.get("code").asInt()).isEqualTo(1001);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(1001));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.size()).isEqualTo(5);
    }

    @Test
    @DisplayName("参数类型不匹配 → 400 + 1001（统一信封）")
    void argumentTypeMismatchBecomesParamMissing() throws Exception {
        MvcResult result = mvc()
                .perform(get("/cred/test/typed/{id}", "not-a-number").header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.PARAM_MISSING);
        assertThat(body.get("code").asInt()).isEqualTo(1001);
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.size()).isEqualTo(5);
    }

    @Test
    @DisplayName("非法 JSON body → 400 + 1002（统一信封）")
    void unreadableBodyBecomesParamFormat() throws Exception {
        MvcResult result = mvc()
                .perform(post("/cred/test/body")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"merchantId\": ")
                        .header(TraceId.HEADER_NAME, TRACE_ID))
                .andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(body.get("code").asInt()).isEqualTo(1002);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(1002));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(body.get("traceId").asText()).isEqualTo(TRACE_ID);
        assertThat(body.size()).isEqualTo(5);
    }

    /** 响应体按 UTF-8 解码后解析成 JSON 树（断言信封键值与 data=null）。 */
    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 只装配被测 advice 与一个抛异常的桩控制器：不起 Spring 容器，不连 MySQL / Redis。 */
    private static MockMvc mvc() {
        return MockMvcBuilders.standaloneSetup(new ThrowingController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /**
     * 桩控制器（只存在于测试源）：把入参业务码原样抛成 {@link CredBusinessException}，
     * 并各提供一个唯一键冲突与一个数据访问异常入口，用于驱动 advice 的全部映射分支。
     */
    @RestController
    static class ThrowingController {

        @GetMapping("/cred/test/business/{code}")
        public Envelope<Object> business(@PathVariable int code) {
            throw new CredBusinessException(code, "测试用业务拒绝（内部措辞不出现于响应）");
        }

        @GetMapping("/cred/test/duplicate-key")
        public Envelope<Object> duplicateKey() {
            throw new DuplicateKeyException("Duplicate entry for key 'uk_license_no_hash'");
        }

        @GetMapping("/cred/test/data-access")
        public Envelope<Object> dataAccess() {
            throw new TransientDataAccessResourceException("数据库连接不可用（内部措辞不出现于响应）");
        }

        /** 真实链路：本项目无 mybatis-spring，SQL 失败以 PersistenceException 包装 SQLException 抛出。 */
        @GetMapping("/cred/test/persistence")
        public Envelope<Object> persistence() {
            throw new PersistenceException(
                    "### SQL: SELECT redblack_id FROM redblack LIMIT 100 OFFSET -200",
                    new SQLException("boom: You have an error in your SQL syntax near '-200'"));
        }

        /** 不经 MyBatis 包装的裸 JDBC 失败（同一 DB_ERROR 口径）。 */
        @GetMapping("/cred/test/sql")
        public Envelope<Object> sql() throws SQLException {
            throw new SQLException("boom: connection reset by peer");
        }

        /** 兜底分支：未受控运行时异常，message 里故意放内部细节，断言它不出现在响应体。 */
        @GetMapping("/cred/test/unexpected")
        public Envelope<Object> unexpected() {
            throw new IllegalStateException(
                    "连接失败 jdbc:mysql://10.0.0.9:3306/cred?password=secret 由 GlobalExceptionHandlerTest 抛出");
        }

        /** 缺必填查询参数分支：不传 merchantId 即触发 MissingServletRequestParameterException。 */
        @GetMapping("/cred/test/required")
        public Envelope<Object> required(@RequestParam("merchantId") String merchantId) {
            return Envelope.ok(Map.of("merchantId", merchantId), TraceId.ABSENT);
        }

        /** 参数类型不匹配分支：路径段不是 int 即触发 MethodArgumentTypeMismatchException。 */
        @GetMapping("/cred/test/typed/{id}")
        public Envelope<Object> typed(@PathVariable("id") int id) {
            return Envelope.ok(Map.of("id", id), TraceId.ABSENT);
        }

        /** 非法 JSON body 分支：转换失败抛 HttpMessageNotReadableException，不会进入本方法。 */
        @PostMapping("/cred/test/body")
        public Envelope<Object> body(@RequestBody Map<String, Object> body) {
            return Envelope.ok(body, TraceId.ABSENT);
        }
    }
}
