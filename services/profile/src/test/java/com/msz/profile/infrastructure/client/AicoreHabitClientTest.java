package com.msz.profile.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.msz.profile.application.port.AicoreUnavailableException;
import com.msz.profile.application.port.HabitSummaryCommand;
import com.msz.profile.domain.model.HabitFailureReason;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import java.math.BigDecimal;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.test.web.client.MockRestServiceServer;

/**
 * 任务 3.1 / 3.2 验收：AICORE 习惯计算客户端（{@link AicoreHabitClient}）的契约构造与失败映射。
 *
 * <p><b>不依赖真实 AICORE</b>：用 {@link MockRestServiceServer} 断言「发出去的报文长什么样」与
 * 「各种失败怎么归类」，这正是 3.2 判定失败分支的入口——分类错了，应用层就不知道该保留上一版。</p>
 *
 * <p><b>覆盖点</b>：请求字段逐字对齐契约（含 {@code acc_} 账户形态、窗口日期、日聚合行、内部 Token 头）；
 * 响应里 {@code habitId} / {@code factorId} 原样解析；{@code 504 → TIMEOUT}、{@code 5xx → UNAVAILABLE}、
 * {@code 4xx / 信封失败 / JSON 非法 / 字段越界 → INVALID_RESPONSE}。</p>
 */
class AicoreHabitClientTest {

    private static final long ACCOUNT = 20261122001L;
    private static final String TOKEN = "test-internal-token";
    private static final String HABIT_ID = "hab_8f7e6d5c4b3a2910abcdef012345";
    private static final String FACTOR_ID = "fac_3a2b1c0d9e8f7766554433221100";

    @Test
    @DisplayName("3.1 成功响应：按契约构造请求（acc_ 账户 / 窗口 / 日聚合 / 内部 Token），字段逐字解析")
    void parsesContractResponseAndSendsContractShapedRequest() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        AicoreHabitClient client = new AicoreHabitClient(builder.build(), TOKEN);

        server.expect(requestTo("/aicore/habit/summarize"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("X-Internal-Token", TOKEN))
                .andExpect(jsonPath("$.accountId").value("acc_" + ACCOUNT))
                .andExpect(jsonPath("$.periodStart").value("2026-08-24"))
                .andExpect(jsonPath("$.periodEnd").value("2026-11-21"))
                .andExpect(jsonPath("$.sampleSource").value("BEHAVIOR"))
                .andExpect(jsonPath("$.windowDays").value(90))
                .andExpect(jsonPath("$.minSampleCount").value(20))
                .andExpect(jsonPath("$.behaviorDailyAgg[0].statDate").value("2026-11-21"))
                .andExpect(jsonPath("$.behaviorDailyAgg[0].eventType").value("VIEW"))
                .andExpect(jsonPath("$.behaviorDailyAgg[0].categoryCode").value("CAT_FOOD_GRAIN"))
                .andExpect(jsonPath("$.behaviorDailyAgg[0].eventCount").value(12))
                .andExpect(jsonPath("$.behaviorDailyAgg[0].factorSnapshot").doesNotExist())
                .andRespond(withSuccess(successBody(), MediaType.APPLICATION_JSON));

        HabitSummaryResult result = client.summarize(command());

        assertThat(result.accountId()).isEqualTo("acc_" + ACCOUNT);
        assertThat(result.habits()).hasSize(1);
        assertThat(result.habits().get(0).habitId()).as("AICORE 发号原样返回，客户端不改号").isEqualTo(HABIT_ID);
        assertThat(result.habits().get(0).habitType()).isEqualTo("CATEGORY_PREF");
        assertThat(result.habits().get(0).topicKey()).isEqualTo("CAT_FOOD_GRAIN");
        assertThat(result.habits().get(0).weight()).isEqualByComparingTo(new BigDecimal("0.72"));
        assertThat(result.habits().get(0).confidence()).isEqualByComparingTo(new BigDecimal("0.85"));
        assertThat(result.habits().get(0).sampleCount()).isEqualTo(37);
        assertThat(result.habits().get(0).evidence()).hasSize(1);
        assertThat(result.habits().get(0).evidence().get(0).summary()).contains("溯源链完整");
        assertThat(result.factors()).hasSize(1);
        assertThat(result.factors().get(0).factorId()).isEqualTo(FACTOR_ID);
        assertThat(result.factors().get(0).factorCode()).isEqualTo("PRICE");
        assertThat(result.sampleSource()).as("样本来源原样回传（无交易期必须是 BEHAVIOR）").isEqualTo("BEHAVIOR");
        assertThat(result.computedAt()).isEqualTo(Instant.parse("2026-11-22T02:00:00Z"));
        assertThat(result.isEmpty()).isFalse();
        assertThat(result.windowDays()).isEqualTo(90);
        server.verify();
    }

    @Test
    @DisplayName("3.2 504（依赖超时）→ TIMEOUT；5xx → UNAVAILABLE；4xx → INVALID_RESPONSE")
    void mapsHttpFailuresToFailureReasons() {
        assertThat(reasonOf(withStatus(HttpStatus.GATEWAY_TIMEOUT)))
                .isEqualTo(HabitFailureReason.TIMEOUT);
        assertThat(reasonOf(withStatus(HttpStatus.INTERNAL_SERVER_ERROR)))
                .isEqualTo(HabitFailureReason.UNAVAILABLE);
        assertThat(reasonOf(withStatus(HttpStatus.BAD_REQUEST)))
                .isEqualTo(HabitFailureReason.INVALID_RESPONSE);
        assertThat(reasonOf(withStatus(HttpStatus.UNAUTHORIZED)))
                .isEqualTo(HabitFailureReason.INVALID_RESPONSE);
        assertThat(reasonOf(withStatus(HttpStatus.TOO_MANY_REQUESTS)))
                .isEqualTo(HabitFailureReason.INVALID_RESPONSE);
    }

    @Test
    @DisplayName("3.2 信封 code≠0（HTTP 200）→ INVALID_RESPONSE：不把失败信封当结论落库")
    void envelopeFailureCodeIsInvalidResponse() {
        assertThat(reasonOf(withSuccess("{\"code\":5000,\"message\":\"服务内部错误\",\"data\":null}",
                MediaType.APPLICATION_JSON)))
                .isEqualTo(HabitFailureReason.INVALID_RESPONSE);
    }

    @Test
    @DisplayName("3.2 响应不是 JSON / 缺 data → INVALID_RESPONSE")
    void malformedBodyIsInvalidResponse() {
        assertThat(reasonOf(withSuccess("not-json", MediaType.APPLICATION_JSON)))
                .isEqualTo(HabitFailureReason.INVALID_RESPONSE);
        assertThat(reasonOf(withSuccess("{\"code\":0,\"data\":null}", MediaType.APPLICATION_JSON)))
                .isEqualTo(HabitFailureReason.INVALID_RESPONSE);
    }

    @Test
    @DisplayName("3.2 权重越界（1.5）/ 码表外因素码 / accountId 回显不一致 → INVALID_RESPONSE")
    void contractViolationsAreInvalidResponse() {
        assertThat(reasonOf(withSuccess(successBody().replace("\"weight\":0.72", "\"weight\":1.5"),
                MediaType.APPLICATION_JSON)))
                .as("权重越界不得写进 decimal(5,4)").isEqualTo(HabitFailureReason.INVALID_RESPONSE);
        assertThat(reasonOf(withSuccess(successBody().replace("\"PRICE\"", "\"TIMELINESS\""),
                MediaType.APPLICATION_JSON)))
                .as("十码之外的因素码不兼容映射，按响应不合法处理").isEqualTo(HabitFailureReason.INVALID_RESPONSE);
        assertThat(reasonOf(withSuccess(successBody().replace("acc_" + ACCOUNT, "acc_999"),
                MediaType.APPLICATION_JSON)))
                .as("回显不一致说明响应对错了请求").isEqualTo(HabitFailureReason.INVALID_RESPONSE);
    }

    @Test
    @DisplayName("3.1 样本不足：habits / factors 空数组原样返回（isEmpty=true），不硬凑")
    void emptySummaryIsParsed() {
        String body = "{\"code\":0,\"message\":\"ok\",\"data\":{\"accountId\":\"acc_" + ACCOUNT
                + "\",\"habits\":[],\"factors\":[],\"isEmpty\":true,\"sampleSource\":\"BEHAVIOR\","
                + "\"computedAt\":\"2026-11-22T02:00:00Z\",\"windowDays\":90}}";
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        AicoreHabitClient client = new AicoreHabitClient(builder.build(), TOKEN);
        server.expect(requestTo("/aicore/habit/summarize"))
                .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));

        HabitSummaryResult result = client.summarize(command());

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.habits()).isEmpty();
        assertThat(result.factors()).isEmpty();
        server.verify();
    }

    @Test
    @DisplayName("3.2 I/O 失败分类：套接字超时 → TIMEOUT，连接被拒 → UNAVAILABLE")
    void classifiesIoFailures() {
        assertThat(AicoreHabitClient.reasonForFailure(
                new ResourceAccessException("read timed out", new SocketTimeoutException("Read timed out"))))
                .isEqualTo(HabitFailureReason.TIMEOUT);
        assertThat(AicoreHabitClient.reasonForFailure(
                new ResourceAccessException("connection refused", new ConnectException("Connection refused"))))
                .isEqualTo(HabitFailureReason.UNAVAILABLE);
        assertThat(AicoreHabitClient.reasonForStatus(HttpStatus.GATEWAY_TIMEOUT))
                .isEqualTo(HabitFailureReason.TIMEOUT);
        assertThat(AicoreHabitClient.reasonForStatus(HttpStatus.REQUEST_TIMEOUT))
                .isEqualTo(HabitFailureReason.TIMEOUT);
        assertThat(AicoreHabitClient.reasonForStatus(HttpStatus.SERVICE_UNAVAILABLE))
                .isEqualTo(HabitFailureReason.UNAVAILABLE);
    }

    // ---------------------------------------------------------- 构造

    /** 用一次真实的 mock 往返把「请求 + 响应」走到异常分支，返回归类后的失败原因。 */
    private HabitFailureReason reasonOf(org.springframework.test.web.client.ResponseCreator response) {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        AicoreHabitClient client = new AicoreHabitClient(builder.build(), TOKEN);
        server.expect(requestTo("/aicore/habit/summarize")).andRespond(response);
        try {
            client.summarize(command());
        } catch (AicoreUnavailableException e) {
            return e.reason();
        }
        throw new AssertionError("预期 AicoreUnavailableException，但调用成功返回");
    }

    private HabitSummaryCommand command() {
        return new HabitSummaryCommand("acc_" + ACCOUNT,
                LocalDate.of(2026, 8, 24), LocalDate.of(2026, 11, 21), "BEHAVIOR", 90, 20,
                List.of(new HabitSummaryCommand.DailyAgg(LocalDate.of(2026, 11, 21), "VIEW",
                        "CAT_FOOD_GRAIN", 12, 480, null, null)));
    }

    private String successBody() {
        return "{\"code\":0,\"message\":\"ok\",\"data\":{"
                + "\"accountId\":\"acc_" + ACCOUNT + "\","
                + "\"habits\":[{\"habitId\":\"" + HABIT_ID + "\",\"habitType\":\"CATEGORY_PREF\","
                + "\"topicKey\":\"CAT_FOOD_GRAIN\",\"weight\":0.72,\"confidence\":0.85,\"sampleCount\":37,"
                + "\"evidence\":[{\"summary\":\"近 90 天内 11 次在同类中选择了溯源链完整的选项\","
                + "\"occurredAt\":\"2026-09-10T09:30:00Z\"}]}],"
                + "\"factors\":[{\"factorId\":\"" + FACTOR_ID + "\",\"factorCode\":\"PRICE\","
                + "\"weight\":0.42,\"confidence\":0.85,\"sampleCount\":17,"
                + "\"evidence\":[{\"summary\":\"17 次采购中 11 次在同类中选择单价较低且溯源完整的选项\"}]}],"
                + "\"isEmpty\":false,\"sampleSource\":\"BEHAVIOR\","
                + "\"computedAt\":\"2026-11-22T02:00:00Z\",\"windowDays\":90}}";
    }
}