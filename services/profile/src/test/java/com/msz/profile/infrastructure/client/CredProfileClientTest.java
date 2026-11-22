package com.msz.profile.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.msz.profile.application.port.CredCaller;
import com.msz.profile.application.port.CredMerchantSnapshot;
import com.msz.profile.application.port.CredUnavailableException;
import java.math.BigDecimal;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/**
 * CRED 客户端契约用例（任务 7.2）：断言被调路径、请求头与响应字段逐个对齐
 * {@code services/cred/docs/openapi.yaml}，不臆造字段。
 *
 * <p><b>覆盖点</b>：正常（档案 + {@code /cred/scores} 的 {@code score}）、信用分 404 降级、
 * 商户 404、CRED 5xx → {@code CredUnavailableException}、内部 Token 与身份头转发。</p>
 *
 * <p>用 {@link MockRestServiceServer} 打桩 HTTP，不起 CRED、不连网络。</p>
 */
class CredProfileClientTest {

    private static final String BASE_URL = "http://localhost:8085";

    private static final String MERCHANT_ID = "m_20260825001";

    private static final String INTERNAL_TOKEN = "test-internal-token";

    private static final CredCaller CALLER = new CredCaller("20260825001", "MERCHANT");

    private static final String MERCHANT_JSON = """
            {"code":0,"message":"成功","data":{"archive":{"merchantId":"m_20260825001",
            "name":"张*饭馆","category":"餐饮","license":{"licenseNo":"91130100**********",
            "validTo":"2030-12-31"},"punishments":["警告一次"],"inspections":["抽检通过"],
            "complaintRate":0.01,"reviewRate":0.95,"creditScore":90,"anomalyTags":["证照临期"]},
            "priceList":null,"commitment":null,"ageGate":null},"traceId":"t","timestamp":"2026-11-01T10:00:00Z"}
            """;

    private static final String SCORE_JSON = """
            {"code":0,"message":"成功","data":{"subjectId":"m_20260825001","subjectType":"MERCHANT",
            "score":90,"dims":[],"updatedAt":"2026-11-01T10:00:00Z"},"traceId":"t",
            "timestamp":"2026-11-01T10:00:00Z"}
            """;

    private MockRestServiceServer server;

    private CredProfileClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
        server = MockRestServiceServer.bindTo(builder).build();
        client = new CredProfileClient(builder.build(), INTERNAL_TOKEN);
    }

    @Test
    @DisplayName("7.2 正常：调 /cred/merchants/{id} 与 /cred/scores/{id}，带内部 Token + 转发身份，信用分取 score")
    void readsArchiveAndScoreFromCred() {
        expectMerchant();
        server.expect(requestTo(BASE_URL + "/cred/scores/" + MERCHANT_ID))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header(CredProfileClient.INTERNAL_TOKEN_HEADER, INTERNAL_TOKEN))
                .andExpect(header(CredProfileClient.USER_ID_HEADER, "20260825001"))
                .andRespond(withSuccess(SCORE_JSON, MediaType.APPLICATION_JSON));

        Optional<CredMerchantSnapshot> snapshot = client.fetch(MERCHANT_ID, CALLER);

        server.verify();
        assertThat(snapshot).isPresent();
        assertThat(snapshot.get().archive().merchantId()).isEqualTo(MERCHANT_ID);
        assertThat(snapshot.get().archive().name()).isEqualTo("张*饭馆");
        assertThat(snapshot.get().archive().category()).isEqualTo("餐饮");
        assertThat(snapshot.get().archive().licenseNo()).isEqualTo("91130100**********");
        assertThat(snapshot.get().archive().licenseValidTo()).isEqualTo("2030-12-31");
        assertThat(snapshot.get().archive().punishments()).containsExactly("警告一次");
        assertThat(snapshot.get().archive().inspections()).containsExactly("抽检通过");
        assertThat(snapshot.get().archive().complaintRate()).isEqualByComparingTo(new BigDecimal("0.01"));
        assertThat(snapshot.get().archive().reviewRate()).isEqualByComparingTo(new BigDecimal("0.95"));
        assertThat(snapshot.get().archive().anomalyTags()).containsExactly("证照临期");
        // 信用分只取 /cred/scores 的 score（C-10：不混用档案 creditScore）
        assertThat(snapshot.get().creditScore()).isEqualByComparingTo(new BigDecimal("90"));
        assertThat(snapshot.get().scoreUpdatedAt()).isEqualTo("2026-11-01T10:00:00Z");
    }

    @Test
    @DisplayName("7.2 信用分 404：按 C-10 降级为「无信用分」（creditScore=null），档案照常返回")
    void scoreNotFoundDegradesToNoCreditScore() {
        expectMerchant();
        server.expect(requestTo(BASE_URL + "/cred/scores/" + MERCHANT_ID))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}"));

        Optional<CredMerchantSnapshot> snapshot = client.fetch(MERCHANT_ID, CALLER);

        server.verify();
        assertThat(snapshot).isPresent();
        assertThat(snapshot.get().creditScore()).isNull();
        assertThat(snapshot.get().scoreUpdatedAt()).isNull();
    }

    @Test
    @DisplayName("7.2 商户 404：端口返回 empty（应用层映射 404 + 3006），不再请求信用分")
    void merchantNotFoundReturnsEmpty() {
        server.expect(requestTo(BASE_URL + "/cred/merchants/" + MERCHANT_ID))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":3006,\"message\":\"对象不存在\",\"data\":null}"));

        assertThat(client.fetch(MERCHANT_ID, CALLER)).isEmpty();
        server.verify();
    }

    @Test
    @DisplayName("7.2 CRED 5xx：抛 CredUnavailableException（应用层映射 5002），不降级为 404、不伪造分数")
    void credServerErrorRaisesUnavailable() {
        server.expect(requestTo(BASE_URL + "/cred/merchants/" + MERCHANT_ID))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR));

        assertThatThrownBy(() -> client.fetch(MERCHANT_ID, CALLER))
                .isInstanceOf(CredUnavailableException.class);
        server.verify();
    }

    @Test
    @DisplayName("7.2 响应信封不合法（code!=0）：抛 CredUnavailableException，不把空档案当未知商户")
    void invalidEnvelopeRaisesUnavailable() {
        server.expect(requestTo(BASE_URL + "/cred/merchants/" + MERCHANT_ID))
                .andRespond(withSuccess("{\"code\":5000,\"message\":\"内部错误\",\"data\":null}",
                        MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client.fetch(MERCHANT_ID, CALLER))
                .isInstanceOf(CredUnavailableException.class);
        server.verify();
    }

    private void expectMerchant() {
        server.expect(requestTo(BASE_URL + "/cred/merchants/" + MERCHANT_ID))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header(CredProfileClient.INTERNAL_TOKEN_HEADER, INTERNAL_TOKEN))
                .andExpect(header(CredProfileClient.USER_ID_HEADER, "20260825001"))
                .andExpect(header(CredProfileClient.USER_ROLE_HEADER, "MERCHANT"))
                .andRespond(withSuccess(MERCHANT_JSON, MediaType.APPLICATION_JSON));
    }
}