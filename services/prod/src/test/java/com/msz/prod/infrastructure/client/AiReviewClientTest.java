package com.msz.prod.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.AiTaskResult;
import com.msz.prod.application.port.AiTaskStatus;
import com.msz.prod.application.port.OcrSubmission;
import com.msz.prod.application.port.VisionReviewSubmission;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.domain.ItemStatus;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import com.msz.prod.support.FakeItemMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.ClientHttpRequest;
import org.springframework.http.client.ClientHttpRequestFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

/**
 * 任务 10.2 验收：AICORE 客户端（{@link AicoreClient}）。
 *
 * <p>覆盖：视觉受理 {@code 200} 返 {@code taskId}、OCR 受理 {@code 202}、任务轮询
 * {@code GET /aicore/tasks/{taskId}}、通道失败 {@code 502} + {@code 4003} 转人工、超时
 * {@code 504} + {@code 5002}，以及 <b>「AI 结果不改写 item.status」的反向断言</b>
 * （R-05 / C8：提交 + 轮询到 SUCCEEDED / MANUAL_REVIEW 后商品行状态逐字不变，客户端也没有写
 * {@code item} 的能力）。</p>
 */
class AiReviewClientTest {

    private static final String BASE_URL = "http://localhost:8083";

    private static final String TOKEN = "test-aicore-token";

    private static final String TASK_ID = "task_2026119f2e7c1a3b4d5e6f7a8b9";

    private static final ObjectMapper JSON = new ObjectMapper();

    private MockRestServiceServer server;

    private AicoreClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        server = MockRestServiceServer.bindTo(builder).build();
        client = new AicoreClient(builder.build(), TOKEN);
    }

    @Test
    @DisplayName("10.2 视觉审核：POST /aicore/vision/reviews（受理码 200）→ 返回 taskId，请求体按契约构造")
    void submitsVisionReviewAndReturnsTaskId() {
        server.expect(requestTo(BASE_URL + "/aicore/vision/reviews"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header(ClientHeaders.INTERNAL_TOKEN_HEADER, TOKEN))
                .andExpect(content().json("""
                        {"images":["oss://review/a.jpg","oss://review/b.jpg"],"bizType":"RAW_MATERIAL"}
                        """))
                .andRespond(withSuccess(accepted(TASK_ID), MediaType.APPLICATION_JSON));

        String taskId = client.submitVisionReview(
                new VisionReviewSubmission(List.of("oss://review/a.jpg", "oss://review/b.jpg"), "RAW_MATERIAL"));

        server.verify();
        assertThat(taskId).isEqualTo(TASK_ID);
    }

    @Test
    @DisplayName("10.2 OCR：POST /aicore/ocr 受理码 202 也返回 taskId（200 仅容错）")
    void submitsOcrAndReturnsTaskId() {
        server.expect(requestTo(BASE_URL + "/aicore/ocr"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().json("""
                        {"imageKey":"cert/oss/2026/11/a.jpg","docType":"BUSINESS_LICENSE"}
                        """))
                .andRespond(withStatus(HttpStatus.ACCEPTED)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(accepted(TASK_ID)));

        String taskId = client.submitOcr(new OcrSubmission("cert/oss/2026/11/a.jpg", "BUSINESS_LICENSE"));

        server.verify();
        assertThat(taskId).isEqualTo(TASK_ID);
    }

    @Test
    @DisplayName("10.2 任务轮询：GET /aicore/tasks/{taskId} 的 TaskStatus 映射；404 返回 empty")
    void pollsTaskStatus() {
        server.expect(requestTo(BASE_URL + "/aicore/tasks/" + TASK_ID))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(taskResult(TASK_ID, "SUCCEEDED"), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/aicore/tasks/" + TASK_ID))
                .andRespond(withSuccess(taskResult(TASK_ID, "MANUAL_REVIEW"), MediaType.APPLICATION_JSON));

        Optional<AiTaskResult> succeeded = client.findTask(TASK_ID);
        Optional<AiTaskResult> manual = client.findTask(TASK_ID);

        server.verify();
        assertThat(succeeded).isPresent();
        assertThat(succeeded.get().taskId()).isEqualTo(TASK_ID);
        assertThat(succeeded.get().status()).isEqualTo(AiTaskStatus.SUCCEEDED);
        assertThat(manual.get().status()).isEqualTo(AiTaskStatus.MANUAL_REVIEW);

        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        MockRestServiceServer notFoundServer = MockRestServiceServer.bindTo(builder).build();
        notFoundServer.expect(requestTo(BASE_URL + "/aicore/tasks/" + TASK_ID))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}"));
        assertThat(new AicoreClient(builder.build(), TOKEN).findTask(TASK_ID)).isEmpty();
        notFoundServer.verify();
    }

    @Test
    @DisplayName("10.2 通道失败：502 + 4003 转人工复核（不抛 500、不静默成功）")
    void channelFailureMapsTo502With4003() {
        server.expect(requestTo(BASE_URL + "/aicore/vision/reviews"))
                .andRespond(withStatus(HttpStatus.BAD_GATEWAY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":4003,\"message\":\"视觉 API 失败或超时，已转人工复核队列\",\"data\":null}"));

        assertThatThrownBy(() -> client.submitVisionReview(
                new VisionReviewSubmission(List.of("oss://review/a.jpg"), "RAW_MATERIAL")))
                .isInstanceOf(ReadFailureException.class)
                .satisfies(e -> assertThat(((ReadFailureException) e).code())
                        .isEqualTo(ErrorCode.AI_API_FAILED));

        ResponseEntity<?> mapped = new GlobalExceptionHandler().handleReadFailure(
                new ReadFailureException(ErrorCode.AI_API_FAILED, "AICORE 通道失败"),
                new MockHttpServletRequest());
        assertThat(mapped.getStatusCode()).isEqualTo(HttpStatus.BAD_GATEWAY);
        JsonNode body = JSON.valueToTree(mapped.getBody());
        assertThat(body.path("code").asInt()).isEqualTo(4003);
        assertThat(body.path("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.AI_API_FAILED));
    }

    @Test
    @DisplayName("10.2 超时：ResourceAccessException 上抛 → 504 + 5002（转人工）")
    void timeoutMapsTo504With5002() {
        AicoreClient timingOut = new AicoreClient(
                RestClient.builder().baseUrl(BASE_URL)
                        .requestFactory(new TimeoutRequestFactory()).build(), TOKEN);

        assertThatThrownBy(() -> timingOut.submitOcr(new OcrSubmission("cert/a.jpg", "PERMIT")))
                .isInstanceOf(ResourceAccessException.class);

        ResponseEntity<?> mapped = new GlobalExceptionHandler().handleDependencyTimeout(
                new SocketTimeoutException("Read timed out"), new MockHttpServletRequest());
        assertThat(mapped.getStatusCode()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(JSON.valueToTree(mapped.getBody()).path("code").asInt()).isEqualTo(5002);
    }

    @Test
    @DisplayName("10.2 R-05/C8 反向断言：提交 + 轮询到 SUCCEEDED/MANUAL_REVIEW 后 item.status 逐字不变")
    void aiResultsNeverChangeItemStatus() throws Exception {
        FakeItemMapper items = new FakeItemMapper();
        items.add(9601L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED", "2026-11-20T10:00:00Z");
        String before = statusOf(items, 9601L);
        assertThat(before).isEqualTo("LISTED");

        server.expect(requestTo(BASE_URL + "/aicore/vision/reviews"))
                .andRespond(withSuccess(accepted(TASK_ID), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/aicore/tasks/" + TASK_ID))
                .andRespond(withSuccess(taskResult(TASK_ID, "SUCCEEDED"), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/aicore/tasks/" + TASK_ID))
                .andRespond(withSuccess(taskResult(TASK_ID, "MANUAL_REVIEW"), MediaType.APPLICATION_JSON));

        String taskId = client.submitVisionReview(
                new VisionReviewSubmission(List.of("oss://review/a.jpg"), "RAW_MATERIAL"));
        assertThat(client.findTask(taskId).orElseThrow().status()).isEqualTo(AiTaskStatus.SUCCEEDED);
        assertThat(client.findTask(taskId).orElseThrow().status()).isEqualTo(AiTaskStatus.MANUAL_REVIEW);
        server.verify();

        assertThat(statusOf(items, 9601L))
                .as("AI 只标记不决策：任何结果都不得改写商品终态")
                .isEqualTo(before);

        assertThat(AicoreClient.class.getInterfaces())
                .as("客户端只实现出向端口，不暴露任何写 item 的入口")
                .containsExactly(AiReviewPort.class);
        assertThat(Arrays.stream(AicoreClient.class.getDeclaredConstructors())
                .flatMap(constructor -> Arrays.stream(constructor.getParameterTypes())))
                .as("构造依赖里不得出现 Mapper / 会话工厂 / 状态枚举")
                .doesNotContain(ItemMapper.class, SqlSessionFactory.class, ItemStatus.class);
        assertThat(Arrays.stream(AicoreClient.class.getDeclaredFields())
                .filter(field -> !Modifier.isStatic(field.getModifiers()))
                .map(Field::getType))
                .as("实例字段只有「HTTP 客户端 + 内部 Token」，没有任何可写 item 的依赖")
                .containsExactlyInAnyOrder(RestClient.class, String.class);
    }

    @Test
    @DisplayName("10.2 入参按契约校验：images 1~9 张、bizType/imageKey/docType 必填，缺失即参数错误")
    void validatesRequestShapeAgainstContract() {
        assertThatThrownBy(() -> client.submitVisionReview(new VisionReviewSubmission(List.of(), "RAW_MATERIAL")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("1~9");
        assertThatThrownBy(() -> client.submitVisionReview(new VisionReviewSubmission(
                List.of("a", "b", "c", "d", "e", "f", "g", "h", "i", "j"), "RAW_MATERIAL")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> client.submitOcr(new OcrSubmission("", "PERMIT")))
                .isInstanceOf(IllegalArgumentException.class);
        server.verify();
    }

    private static String statusOf(FakeItemMapper items, long itemId) {
        ItemEntity row = items.row(itemId);
        return row == null ? null : row.getStatus();
    }

    private static String accepted(String taskId) {
        return """
                {"code":0,"message":"成功","data":{"taskId":"%s","status":"PROCESSING"},
                "traceId":"t","timestamp":"2026-11-01T10:00:00Z"}
                """.formatted(taskId);
    }

    private static String taskResult(String taskId, String status) {
        return """
                {"code":0,"message":"成功","data":{"taskId":"%s","type":"VISION_REVIEW","status":"%s",
                "progress":100,"createdAt":"2026-11-01T10:00:00Z"},
                "traceId":"t","timestamp":"2026-11-01T10:00:00Z"}
                """.formatted(taskId, status);
    }

    /** 执行即抛 {@link SocketTimeoutException} 的请求工厂（模拟 AICORE 3000ms 读超时）。 */
    private static final class TimeoutRequestFactory implements ClientHttpRequestFactory {

        @Override
        public ClientHttpRequest createRequest(URI uri, HttpMethod httpMethod) {
            return new ClientHttpRequest() {

                private final HttpHeaders headers = new HttpHeaders();

                @Override
                public HttpMethod getMethod() {
                    return httpMethod;
                }

                @Override
                public URI getURI() {
                    return uri;
                }

                @Override
                public Map<String, Object> getAttributes() {
                    return new HashMap<>();
                }

                @Override
                public HttpHeaders getHeaders() {
                    return headers;
                }

                @Override
                public OutputStream getBody() {
                    return new ByteArrayOutputStream();
                }

                @Override
                public org.springframework.http.client.ClientHttpResponse execute() throws IOException {
                    throw new SocketTimeoutException("Read timed out（模拟 AICORE 3000ms 读超时）");
                }
            };
        }
    }
}