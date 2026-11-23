package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.BehaviorEventService;
import com.msz.profile.application.profile.InMemoryBehaviorAuthDao;
import com.msz.profile.application.profile.InMemoryBehaviorEventDao;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 2.2 / 2.3 的控制器用例：真实 {@code POST /profile/internal/events} 端点（契约
 * {@code x-external-interfaces} 的内部写附录）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link InternalProfileController} + 真实
 * {@link BehaviorEventService} + 内存 {@link InMemoryBehaviorEventDao} / {@link InMemoryBehaviorAuthDao}
 * + 真实 {@link InternalTokenFilter} + 真实 {@link GlobalExceptionHandler}——鉴权、报文白名单、
 * 幂等、聚合与拒绝分支都是端到端可验的。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>2.2 成功：{@code 200} + {@code data{received:1,deduplicated:0}}；同 {@code eventId} 重试
 *       {@code received:0,deduplicated:1}，行为表仍 1 行、聚合计数不涨；</li>
 *   <li>2.3 脱敏：报文带 {@code content} / {@code message} 一类对话原文字段 → {@code 400 + 1002}
 *       且一行都不落库（不静默剥离后照常入库）；</li>
 *   <li>2.3 授权：无 {@code BEHAVIOR} 授权行（未授权）或授权已撤回 → {@code 422 + 3007}
 *       （平台矩阵把 3xxx 统一映射 422，见 DEVIATION），行为表与聚合表都不新增行；</li>
 *   <li>2.2 入参：缺字段 {@code 1001}、超长/控制字符/非 ISO-8601 {@code 1002}、缺/错内部 Token
 *       {@code 401 + 2001}（过滤器拦截，不进业务）。</li>
 * </ul>
 */
class InternalEventsControllerTest {

    private static final long ACCOUNT = 20260825001L;
    private static final String INTERNAL_TOKEN = "g13-internal-token";
    private static final String TRACE_ID = "g13-events-5f2b9c1e";
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryBehaviorEventDao eventDao;
    private InMemoryBehaviorAuthDao authDao;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        eventDao = new InMemoryBehaviorEventDao();
        authDao = new InMemoryBehaviorAuthDao();
        authDao.seed(ACCOUNT, "BEHAVIOR", true);
        BehaviorEventService events = new BehaviorEventService(authDao, eventDao, idSource());
        mvc = MockMvcBuilders.standaloneSetup(
                        // 内部读端点本用例不触达，故其 Service 传 null（路由注册仍覆盖两个内部端点）
                        new InternalProfileController(null, events))
                .addFilters(new InternalTokenFilter(INTERNAL_TOKEN))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("2.2 POST /profile/internal/events：200 + data{received:1,deduplicated:0}（信封与 traceId 照既有口径）")
    void acceptsValidEvent() throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/events"))
                        .contentType(MediaType.APPLICATION_JSON).content(validBody()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.received").value(1))
                .andExpect(jsonPath("$.data.deduplicated").value(0))
                .andExpect(jsonPath("$.traceId").value(TRACE_ID))
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(fieldNames(data)).as("契约 data 只有 received / deduplicated 两个字段")
                .containsExactlyInAnyOrder("received", "deduplicated");
        assertThat(eventDao.eventRows()).isEqualTo(1);
        assertThat(eventDao.aggRows()).isEqualTo(1);
    }

    @Test
    @DisplayName("2.2 同一 eventId 重试：200 + received:0 / deduplicated:1，行为表仍 1 行、聚合计数仍 1")
    void retryIsDeduplicated() throws Exception {
        mvc.perform(internal(post("/profile/internal/events"))
                        .contentType(MediaType.APPLICATION_JSON).content(validBody()))
                .andExpect(status().isOk());

        mvc.perform(internal(post("/profile/internal/events"))
                        .contentType(MediaType.APPLICATION_JSON).content(validBody()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.received").value(0))
                .andExpect(jsonPath("$.data.deduplicated").value(1));

        assertThat(eventDao.eventRows()).as("重复提交后行为表行数仍为 1").isEqualTo(1);
        assertThat(eventDao.aggEventCount(ACCOUNT, java.time.LocalDate.of(2026, 11, 22), "VIEW",
                "CAT_FOOD_GRAIN")).as("去重不累加计数").isEqualTo(1);
    }

    @Test
    @DisplayName("2.3 报文带对话原文（content/message）→ 400 + 1002，且一行都不落库")
    void dialogTextFieldsAreRejected() throws Exception {
        String withContent = "{\"accountId\":\"" + ACCOUNT + "\",\"eventId\":\"evt_text\","
                + "\"eventType\":\"VIEW\",\"topicKey\":\"CAT_FOOD_GRAIN\",\"ts\":\"2026-11-22T10:00:00Z\","
                + "\"content\":\"用户和助手的对话原文\"}";

        assertRejected(withContent, ErrorCode.PARAM_FORMAT);
        assertRejected(withContent.replace("\"content\"", "\"message\""), ErrorCode.PARAM_FORMAT);
        assertThat(eventDao.eventRows()).as("未声明字段必须整条失败，不静默剥离后入库").isZero();
        assertThat(eventDao.aggRows()).isZero();
    }

    @Test
    @DisplayName("2.3 snake_case 变体不被接受（契约要求 strictly camelCase）→ 400 + 1002")
    void snakeCaseFieldsAreRejected() throws Exception {
        String snake = "{\"accountId\":\"" + ACCOUNT + "\",\"account_id\":\"" + ACCOUNT + "\","
                + "\"eventId\":\"evt_snake\",\"eventType\":\"VIEW\",\"topicKey\":\"CAT_FOOD_GRAIN\","
                + "\"ts\":\"2026-11-22T10:00:00Z\"}";

        assertRejected(snake, ErrorCode.PARAM_FORMAT);
        assertThat(eventDao.eventRows()).isZero();
    }

    @Test
    @DisplayName("2.2 缺必填字段 → 400 + 1001；空请求体同样 1001")
    void missingFieldsRejected() throws Exception {
        String missingTopic = "{\"accountId\":\"" + ACCOUNT + "\",\"eventId\":\"evt_missing\","
                + "\"eventType\":\"VIEW\",\"ts\":\"2026-11-22T10:00:00Z\"}";

        assertRejected(missingTopic, ErrorCode.PARAM_MISSING);
        assertRejected("{}", ErrorCode.PARAM_MISSING);
        assertThat(eventDao.eventRows()).isZero();
    }

    @Test
    @DisplayName("2.3 字段非法：超长 eventId / 控制字符 topicKey / 非 ISO-8601 ts → 400 + 1002")
    void malformedFieldsRejected() throws Exception {
        String longEventId = "{\"accountId\":\"" + ACCOUNT + "\",\"eventId\":\"" + "e".repeat(65) + "\","
                + "\"eventType\":\"VIEW\",\"topicKey\":\"CAT_FOOD_GRAIN\",\"ts\":\"2026-11-22T10:00:00Z\"}";
        String controlChar = "{\"accountId\":\"" + ACCOUNT + "\",\"eventId\":\"evt_ctrl\","
                + "\"eventType\":\"VIEW\",\"topicKey\":\"CAT\\u0007FOOD\",\"ts\":\"2026-11-22T10:00:00Z\"}";
        String badTs = "{\"accountId\":\"" + ACCOUNT + "\",\"eventId\":\"evt_ts\","
                + "\"eventType\":\"VIEW\",\"topicKey\":\"CAT_FOOD_GRAIN\",\"ts\":\"2026-11-22 10:00:00\"}";

        assertRejected(longEventId, ErrorCode.PARAM_FORMAT);
        assertRejected(controlChar, ErrorCode.PARAM_FORMAT);
        assertRejected(badTs, ErrorCode.PARAM_FORMAT);
        assertThat(eventDao.eventRows()).isZero();
    }

    @Test
    @DisplayName("2.3 无 BEHAVIOR 授权行（未授权）→ 422 + 3007，行为/聚合表均无新行（裁决 2）")
    void missingAuthRowRejected() throws Exception {
        long neverAuthorized = 20260825999L;

        MvcResult result = mvc.perform(internal(post("/profile/internal/events"))
                        .contentType(MediaType.APPLICATION_JSON).content(validBody(neverAuthorized)))
                .andExpect(status().isUnprocessableEntity())
                .andReturn();

        assertThat(json(result).path("code").asInt())
                .as("无授权行 = 未授权 → 3007（拒绝原因「未授权（无 BEHAVIOR 授权记录）」进服务端 WARN 日志）")
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(eventDao.eventRows()).isZero();
        assertThat(eventDao.aggRows()).isZero();
    }

    @Test
    @DisplayName("2.3 行为授权已撤回 → 3007（平台矩阵 3xxx → 422），不写任何行（spec「未授权账户的事件被拒」）")
    void revokedAuthRejected() throws Exception {
        authDao.seed(ACCOUNT, "BEHAVIOR", false);

        MvcResult result = mvc.perform(internal(post("/profile/internal/events"))
                        .contentType(MediaType.APPLICATION_JSON).content(validBody()))
                .andExpect(status().isUnprocessableEntity())
                .andReturn();

        assertThat(json(result).path("code").asInt())
                .as("R3：行为授权已撤回 → 3007（拒绝原因进服务端 WARN 日志）")
                .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(eventDao.eventRows()).isZero();
        assertThat(eventDao.aggRows()).isZero();
    }

    @Test
    @DisplayName("2.2 缺 / 错 X-Internal-Token → 401 + 2001，且不进入业务（不落任何行）")
    void internalTokenRequired() throws Exception {
        MvcResult missing = mvc.perform(post("/profile/internal/events")
                        .contentType(MediaType.APPLICATION_JSON).content(validBody()))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertThat(json(missing).path("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);

        MvcResult wrong = mvc.perform(post("/profile/internal/events")
                        .header(InternalTokenFilter.HEADER_NAME, "wrong-token")
                        .contentType(MediaType.APPLICATION_JSON).content(validBody()))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertThat(json(wrong).path("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(eventDao.eventRows()).isZero();
    }

    // ------------------------------------------------------------------ 夹具

    private void assertRejected(String body, int expectedCode) throws Exception {
        MvcResult result = mvc.perform(internal(post("/profile/internal/events"))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(json(result).path("code").asInt()).as("期望业务码 %s", expectedCode).isEqualTo(expectedCode);
    }

    private static MockHttpServletRequestBuilder internal(MockHttpServletRequestBuilder builder) {
        return builder.header(InternalTokenFilter.HEADER_NAME, INTERNAL_TOKEN)
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private static String validBody() {
        return validBody(ACCOUNT);
    }

    private static String validBody(long accountId) {
        return "{\"accountId\":\"" + accountId + "\",\"eventId\":\"evt_8f7e6d5c4b3a\","
                + "\"eventType\":\"VIEW\",\"topicKey\":\"CAT_FOOD_GRAIN\","
                + "\"objectId\":\"item_20260825001\",\"ts\":\"2026-11-22T10:00:00Z\"}";
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static Set<String> fieldNames(JsonNode node) {
        Set<String> names = new LinkedHashSet<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private static ProfileAuditIdSource idSource() {
        ProfileAuditIdSource source = Mockito.mock(ProfileAuditIdSource.class);
        AtomicLong sequence = new AtomicLong(2000L);
        Mockito.when(source.nextAuditId()).thenAnswer(invocation -> sequence.incrementAndGet());
        return source;
    }
}