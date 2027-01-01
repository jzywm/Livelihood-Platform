package com.msz.prod.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.headerDoesNotExist;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.prod.application.item.ItemDetailQuery;
import com.msz.prod.application.item.MyItemQuery;
import com.msz.prod.application.market.MarketSearchQuery;
import com.msz.prod.application.review.ItemReviewTaskQuery;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.application.supplier.SupplierProfileQuery;
import com.msz.prod.application.supplier.SupplierMineQuery;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.controller.ItemReadController;
import com.msz.prod.controller.SupplierController;
import com.msz.prod.support.FakeItemMapper;
import com.msz.prod.support.FakeSessionFactory;
import com.msz.prod.support.FakeSupplierBindingMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.AfterEach;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 任务 10.1 验收：CRED 客户端（{@link CredClient}）。
 *
 * <p>覆盖：{@code X-Internal-Token} 发与不发、{@code TraceId.propagate} 透传、{@code score} →
 * {@code creditScore} 与 {@code dims} → {@code creditDims} 的映射、{@code redblackStatus} 由信用分阈值
 * **本地派生**（不发 {@code /cred/redblack}，该接口没有按主体查询的参数）、
 * CRED {@code 404} 降级（{@code UT-C08} 信用缺项仍 200）、超时 {@code 504} + {@code 5002}
 * （{@code UT-C05}）、{@code trusted = creditScore >= 85} 派生。</p>
 *
 * <p>不连真实 CRED：HTTP 用 {@link MockRestServiceServer} 打桩，超时用「执行即 {@link SocketTimeoutException}
 * 的请求工厂」模拟（真实读超时在 {@code execute()} 里抛出）。</p>
 */
class CredClientTest {

    private static final String BASE_URL = "http://localhost:8085";

    private static final String TOKEN = "test-internal-token";

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String SCORE_JSON = """
            {"code":0,"message":"成功","data":{"subjectId":"s_1","subjectType":"SUPPLIER","score":92,
            "dims":[{"name":"基础合规","weight":0.6,"score":95},{"name":"经营行为","score":87.5}],
            "updatedAt":"2026-11-01T10:00:00Z"},"traceId":"t","timestamp":"2026-11-01T10:00:00Z"}
            """;

    private MockRestServiceServer server;

    private CredClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        server = MockRestServiceServer.bindTo(builder).build();
        client = new CredClient(builder.build(), TOKEN);
    }

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    @DisplayName("10.1 读信用分：GET /cred/scores/{subjectId}，带内部 Token，score→creditScore、dims→creditDims")
    void readsScoreAndDimsWithInternalToken() {
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header(ClientHeaders.INTERNAL_TOKEN_HEADER, TOKEN))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));

        Optional<CreditProfile> profile = client.findCreditProfile("s_1");

        server.verify();
        assertThat(profile).isPresent();
        assertThat(profile.get().creditScore()).isEqualTo(92.0d);
        assertThat(profile.get().creditDims()).hasSize(2);
        assertThat(profile.get().creditDims().get(0).name()).isEqualTo("基础合规");
        assertThat(profile.get().creditDims().get(0).weight()).isEqualTo(0.6d);
        assertThat(profile.get().creditDims().get(0).score()).isEqualTo(95.0d);
        assertThat(profile.get().creditDims().get(1).weight())
                .as("CRED ScoreDim.weight 非必填：缺省按 0，不臆造权重")
                .isZero();
    }

    @Test
    @DisplayName("10.1 traceId 用 TraceId.propagate 原样透传；非法/缺失时不写该头")
    void propagatesTraceIdOnlyWhenValid() {
        MockHttpServletRequest inbound = new MockHttpServletRequest();
        inbound.addHeader("X-Request-Id", "trace-cred-1");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(inbound));
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(header("X-Request-Id", "trace-cred-1"))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));
        assertThat(client.findCreditProfile("s_1")).isPresent();
        server.verify();

        RequestContextHolder.resetRequestAttributes();
        MockHttpServletRequest invalid = new MockHttpServletRequest();
        invalid.addHeader("X-Request-Id", "非法 trace id");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(invalid));
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        MockRestServiceServer second = MockRestServiceServer.bindTo(builder).build();
        second.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(headerDoesNotExist("X-Request-Id"))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));
        assertThat(new CredClient(builder.build(), TOKEN).findCreditProfile("s_1")).isPresent();
        second.verify();
    }

    @Test
    @DisplayName("P-50 出向统一转发 X-User-Id / X-User-Role（缺失/空白不发，不伪造身份）")
    void forwardsInboundIdentityHeadersToCred() {
        MockHttpServletRequest inbound = new MockHttpServletRequest();
        inbound.addHeader("X-User-Id", "1002");
        inbound.addHeader("X-User-Role", "CONSUMER");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(inbound));
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(header(ClientHeaders.USER_ID_HEADER, "1002"))
                .andExpect(header(ClientHeaders.USER_ROLE_HEADER, "CONSUMER"))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));
        assertThat(client.findCreditProfile("s_1")).isPresent();
        server.verify();

        RequestContextHolder.resetRequestAttributes();
        MockHttpServletRequest blank = new MockHttpServletRequest();
        blank.addHeader("X-User-Id", "   ");
        blank.addHeader("X-User-Role", "");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(blank));
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        MockRestServiceServer second = MockRestServiceServer.bindTo(builder).build();
        second.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(headerDoesNotExist(ClientHeaders.USER_ID_HEADER))
                .andExpect(headerDoesNotExist(ClientHeaders.USER_ROLE_HEADER))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));
        assertThat(new CredClient(builder.build(), TOKEN).findCreditProfile("s_1")).isPresent();
        second.verify();
    }

    @Test
    @DisplayName("P-50 无入向请求上下文（定时任务/单测直调）：不发身份头，也不发空 Token")
    void omitsIdentityHeadersWithoutRequestContext() {
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(headerDoesNotExist(ClientHeaders.USER_ID_HEADER))
                .andExpect(headerDoesNotExist(ClientHeaders.USER_ROLE_HEADER))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));
        assertThat(client.findCreditProfile("s_1")).isPresent();
        server.verify();
    }

    @Test
    @DisplayName("10.1 未配置内部 Token 时不发 X-Internal-Token（E-20）")
    void omitsInternalTokenWhenNotConfigured() {
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        MockRestServiceServer tokenless = MockRestServiceServer.bindTo(builder).build();
        tokenless.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andExpect(headerDoesNotExist(ClientHeaders.INTERNAL_TOKEN_HEADER))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));

        assertThat(new CredClient(builder.build(), "").findCreditProfile("s_1")).isPresent();
        tokenless.verify();
    }

    @Test
    @DisplayName("10.1 CRED 404 = 无信用分记录：返回 empty，不抛异常（不阻断列表）")
    void notFoundDegradesToEmpty() {
        server.expect(requestTo(BASE_URL + "/cred/scores/s_unrated"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}"));

        assertThat(client.findCreditProfile("s_unrated")).isEmpty();
        server.verify();
    }

    @Test
    @DisplayName("3.4 CRED 400 + 1002（主体号形态非法）→ 按未解析降级返回 empty，MUST NOT 折成 504 + 5002")
    void badRequestDegradesInsteadOfBecomingGatewayTimeout() {
        // 这是 P-65 的现场：CRED 收到 s_ 号即判参数非法。旧实现把它归入 RestClientException
        // 分支 → 5002 → 网关 504，把「我方送错了主体号」伪装成「依赖不可用」（design D4）。
        server.expect(requestTo(BASE_URL + "/cred/scores/s_0001"))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":1002,\"message\":\"参数格式错误\",\"data\":null}"));

        assertThat(client.findCreditProfile("s_0001"))
                .as("400 MUST 按未解析降级为空，而不是抛 5002")
                .isEmpty();
        // 350*: 若实现退回「折成 5002」，这行会抛 ReadFailureException 而失败
        server.verify();
    }

    @Test
    @DisplayName("3.4 其余 4xx（如 403）同样按未解析降级，不折 5002")
    void otherClientErrorsAlsoDegrade() {
        server.expect(requestTo(BASE_URL + "/cred/scores/s_403"))
                .andRespond(withStatus(HttpStatus.FORBIDDEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":2002,\"message\":\"越权\",\"data\":null}"));
        assertThat(client.findCreditProfile("s_403")).as("4xx 一律降级，不折 5002").isEmpty();
        server.verify();
    }

    @Test
    @DisplayName("3.4 5xx 不是「主体号有问题」：仍按依赖失败上抛 5002（只有 4xx 才降级）")
    void serverErrorsStillFailAsDependencyUnavailable() {
        server.expect(requestTo(BASE_URL + "/cred/scores/s_500"))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":5000,\"message\":\"服务异常\",\"data\":null}"));

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> client.findCreditProfile("s_500"))
                .as("5xx 是依赖故障，仍抛 ReadFailureException（→ 504 + 5002）")
                .isInstanceOf(ReadFailureException.class);
        server.verify();
    }

    @Test
    @DisplayName("10.1 红黑榜由信用分本地派生：不发 /cred/redblack，≥85→RED、<60→BLACK、60~84/无分→NONE")
    void derivesRedBlackStatusFromCreditScoreWithoutCallingRedBlackEndpoint() {
        // 契约 GET /cred/redblack 只有分页榜单、没有按主体查询的参数：本服务 MUST NOT 拼 ?subjectId=
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withSuccess(scoreEnvelopeFor("s_1", 92.0d), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/cred/scores/s_2"))
                .andRespond(withSuccess(scoreEnvelopeFor("s_2", 40.0d), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/cred/scores/s_9"))
                .andRespond(withSuccess(scoreEnvelopeFor("s_9", 70.0d), MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/cred/scores/s_unrated"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}"));

        assertThat(client.findRedBlackStatus("s_1")).isEqualTo(RedBlackStatus.RED);
        assertThat(client.findRedBlackStatus("s_2")).isEqualTo(RedBlackStatus.BLACK);
        assertThat(client.findRedBlackStatus("s_9"))
                .as("60~84 既不上红榜也不上黑榜 → NONE")
                .isEqualTo(RedBlackStatus.NONE);
        assertThat(client.findRedBlackStatus("s_unrated"))
                .as("无信用分记录 → NONE（不臆造榜单状态）")
                .isEqualTo(RedBlackStatus.NONE);
        assertThat(client.findRedBlackStatus("  "))
                .as("空主体不发起任何请求")
                .isEqualTo(RedBlackStatus.NONE);
        server.verify();
    }

    @Test
    @DisplayName("10.1 红黑榜阈值边界：85→RED、84.99→NONE、60→NONE、59.99→BLACK")
    void redBlackThresholdsMatchPublicRule() {
        assertThat(CredClient.fromCreditScore(85.0d)).isEqualTo(RedBlackStatus.RED);
        assertThat(CredClient.fromCreditScore(84.99d)).isEqualTo(RedBlackStatus.NONE);
        assertThat(CredClient.fromCreditScore(60.0d)).isEqualTo(RedBlackStatus.NONE);
        assertThat(CredClient.fromCreditScore(59.99d)).isEqualTo(RedBlackStatus.BLACK);
        assertThat(CredClient.fromCreditScore(0.0d)).isEqualTo(RedBlackStatus.BLACK);
        assertThat(CredClient.RED_MIN_SCORE).isEqualTo(85.0d);
        assertThat(CredClient.BLACK_MAX_SCORE).isEqualTo(60.0d);
    }

    @Test
    @DisplayName("10.1 CRED 5xx：整体按依赖失败（5002 → 504），不返回半成品信用分")
    void serverErrorIsDependencyFailure() {
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":5000,\"message\":\"内部错误\",\"data\":null}"));

        assertThatThrownBy(() -> client.findCreditProfile("s_1"))
                .isInstanceOf(ReadFailureException.class)
                .satisfies(e -> assertThat(((ReadFailureException) e).code())
                        .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT));
        server.verify();
    }

    @Test
    @DisplayName("10.1 读超时：ResourceAccessException 上抛，统一出口映射 504 + 5002（UT-C05）")
    void timeoutBecomesGatewayTimeout() throws Exception {
        CredClient timingOut = new CredClient(
                RestClient.builder().baseUrl(BASE_URL)
                        .requestFactory(new TimeoutRequestFactory()).build(), TOKEN);

        assertThatThrownBy(() -> timingOut.findCreditProfile("s_1"))
                .isInstanceOf(ResourceAccessException.class);

        ResponseEntity<?> mapped = new GlobalExceptionHandler()
                .handleDependencyTimeout(new SocketTimeoutException("Read timed out"),
                        new MockHttpServletRequest());
        assertThat(mapped.getStatusCode()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(JSON.valueToTree(mapped.getBody()).path("code").asInt())
                .isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT);
    }

    @Test
    @DisplayName("10.1 UT-C05 端到端：CRED 超时时列表接口 504 + 5002，不返回半成品页")
    void listRequestTimesOutWith504And5002() throws Exception {
        Fixture fixture = new Fixture();
        fixture.items.add(9501L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-20T10:00:00Z");
        CredClient timingOut = new CredClient(
                RestClient.builder().baseUrl(BASE_URL)
                        .requestFactory(new TimeoutRequestFactory()).build(), TOKEN);

        MvcResult result = fixture.mvc(timingOut).perform(get("/prod/items")).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(504);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(5002);
        assertThat(body.path("data").isNull()).isTrue();
    }

    @Test
    @DisplayName("10.1 UT-C08 端到端：CRED 404 时列表仍 200，creditScore=0.0 + traceComplete=false")
    void listRequestSurvivesMissingCreditProfile() throws Exception {
        Fixture fixture = new Fixture();
        fixture.items.add(9502L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-20T10:00:00Z");
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}"));

        MvcResult result = fixture.mvc(client).perform(get("/prod/items")).andReturn();

        assertThat(result.getResponse().getStatus()).as("信用缺项不得阻断列表").isEqualTo(200);
        JsonNode item = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .at("/data/list/0");
        assertThat(item.path("itemId").asText()).isEqualTo("item_9502");
        assertThat(item.path("creditScore").asDouble()).isEqualTo(0.0d);
        assertThat(item.path("traceComplete").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("10.1 trusted / redblackStatus 均由 CRED 信用分派生：92 → true + RED、84 → false + NONE")
    void trustedIsDerivedFromCreditScore() throws Exception {
        Fixture fixture = new Fixture();
        fixture.bindings.bind(20260825001L, "s_1", "ACTIVE");
        fixture.items.add(9503L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-20T10:00:00Z");

        // 画像读一次 score，红黑榜由分数本地派生 → 再读一次 score（不请求 /cred/redblack）
        String trustedScore = scoreEnvelope(92.0d);
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withSuccess(trustedScore, MediaType.APPLICATION_JSON));
        server.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withSuccess(trustedScore, MediaType.APPLICATION_JSON));
        JsonNode trusted = profile(fixture, client);
        assertThat(trusted.at("/data/supplierProfile/trusted").asBoolean())
                .as("92 分 ≥ 85 → trusted=true").isTrue();
        assertThat(trusted.at("/data/supplierProfile/redblackStatus").asText())
                .as("92 分 ≥ 85 → redblackStatus=RED（本地派生）").isEqualTo("RED");

        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        MockRestServiceServer second = MockRestServiceServer.bindTo(builder).build();
        second.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withSuccess(scoreEnvelope(84.0d), MediaType.APPLICATION_JSON));
        second.expect(requestTo(BASE_URL + "/cred/scores/s_1"))
                .andRespond(withSuccess(scoreEnvelope(84.0d), MediaType.APPLICATION_JSON));
        JsonNode untrusted = profile(fixture, new CredClient(builder.build(), TOKEN));
        assertThat(untrusted.at("/data/supplierProfile/trusted").asBoolean())
                .as("84 分 < 85 → trusted=false（不阻断页面）").isFalse();
        assertThat(untrusted.at("/data/supplierProfile/creditScore").asDouble()).isEqualTo(84.0d);
        assertThat(untrusted.at("/data/supplierProfile/redblackStatus").asText())
                .as("84 分落在 60~84 → NONE").isEqualTo("NONE");
    }

    private static JsonNode profile(Fixture fixture, CredClient credClient) throws Exception {
        MvcResult result = fixture.supplierMvc(credClient)
                .perform(get("/prod/suppliers/s_1").header("X-User-Id", "20260825001"))
                .andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static String scoreEnvelope(double score) {
        return scoreEnvelopeFor("s_1", score);
    }

    private static String scoreEnvelopeFor(String subjectId, double score) {
        return """
                {"code":0,"message":"成功","data":{"subjectId":"%s","subjectType":"SUPPLIER","score":%s,
                "dims":[],"updatedAt":"2026-11-01T10:00:00Z"},"traceId":"t",
                "timestamp":"2026-11-01T10:00:00Z"}
                """.formatted(subjectId, score);
    }

    /** 读接口装配：真实 {@link CredClient} + 内存 Mapper 假件。 */
    private static final class Fixture {

        final FakeItemMapper items = new FakeItemMapper();

        final FakeSupplierBindingMapper bindings = new FakeSupplierBindingMapper();

        private final SqlSessionFactory sessionFactory = FakeSessionFactory.of(items, bindings);

        private final SupplierBindingResolver resolver = new SupplierBindingResolver(sessionFactory);

        MockMvc mvc(CredClient credClient) {
            return MockMvcBuilders.standaloneSetup(new ItemReadController(
                            new MarketSearchQuery(sessionFactory, credClient),
                            new MyItemQuery(sessionFactory, resolver),
                            new ItemDetailQuery(sessionFactory, credClient),
                            new ItemReviewTaskQuery(sessionFactory, resolver)))
                    .setControllerAdvice(new GlobalExceptionHandler())
                    .build();
        }

        MockMvc supplierMvc(CredClient credClient) {
            return MockMvcBuilders.standaloneSetup(
                            new SupplierController(new SupplierProfileQuery(sessionFactory, credClient),
                                    new SupplierMineQuery(resolver)))
                    .setControllerAdvice(new GlobalExceptionHandler())
                    .build();
        }
    }

    /** 执行即抛 {@link SocketTimeoutException} 的请求工厂：模拟真实读超时发生在 {@code execute()}。 */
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
                    throw new SocketTimeoutException("Read timed out（模拟 CRED 2000ms 读超时）");
                }
            };
        }
    }
}
