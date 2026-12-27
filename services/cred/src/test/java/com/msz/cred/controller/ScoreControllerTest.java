package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.application.score.ScoreMineService;
import com.msz.cred.application.score.ScoreQueryService;
import com.msz.cred.application.score.ScoreTestSupport;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.vo.CreditScoreView;
import com.msz.cred.pojo.vo.ScoreMineView;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * {@link ScoreController} 单测（CRED-12 / CRED-13）：信封结构、3006、两维权重和 1、
 * 扣分明细 {@code appealable}、以及「不接受任何身份入参」的签名级断言。
 *
 * <p>不启 Spring 上下文、不连库：控制器直接注入真实应用服务 + 内存 DAO 替身（见
 * {@link ScoreTestSupport}）。</p>
 */
class ScoreControllerTest {

    private ScoreTestSupport.FakeCreditScoreDao creditScoreDao;
    private ScoreController controller;

    @BeforeEach
    void setUp() {
        creditScoreDao = new ScoreTestSupport.FakeCreditScoreDao();
        ScoreTestSupport.FakeMerchantDao merchantDao = new ScoreTestSupport.FakeMerchantDao();
        ScoreTestSupport.FakePersonDao personDao = new ScoreTestSupport.FakePersonDao();
        merchantDao.put(ScoreTestSupport.merchant(1L, 5001L, "张记饭馆", "餐饮"));
        personDao.put(ScoreTestSupport.person(2L, 5002L, "李伟华"));
        controller = new ScoreController(
                new ScoreQueryService(creditScoreDao),
                new ScoreMineService(creditScoreDao, merchantDao, personDao));
    }

    @Test
    @DisplayName("GET /cred/scores/{subjectId}：统一信封 + score/dims/updatedAt，traceId 只透传")
    void scoreReturnsEnvelopeWithDims() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "90"));

        Envelope<CreditScoreView> envelope = controller.score("m_1", request("trace-001"));

        assertThat(envelope.code()).isZero();
        assertThat(envelope.traceId()).isEqualTo("trace-001");
        assertThat(envelope.data()).isNotNull();
        assertThat(envelope.data().subjectId()).isEqualTo("m_1");
        assertThat(envelope.data().subjectType()).isEqualTo("MERCHANT");
        assertThat(envelope.data().score()).isEqualByComparingTo("90");
        assertThat(envelope.data().dims()).hasSize(2);
        assertThat(envelope.data().dims().stream()
                .map(dim -> dim.weight())
                .reduce(BigDecimal.ZERO, BigDecimal::add))
                .isEqualByComparingTo(BigDecimal.ONE);
        assertThat(envelope.data().updatedAt()).endsWith("Z");
    }

    @Test
    @DisplayName("GET /cred/scores/{subjectId}：主体不存在 → 3006")
    void scoreMissingReturns3006() {
        assertThatThrownBy(() -> controller.score("m_404", request(null)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("GET /cred/score/mine：MERCHANT 身份返回本人分数 + 带 appealable 的扣分明细")
    void mineReturnsOwnScoreWithDeductions() {
        CreditScore row = ScoreTestSupport.scoreRow("MERCHANT", 1L, "62");
        row.setDeductions("[{\"reason\":\"投诉办结扣分\",\"points\":-2,"
                + "\"at\":\"2026-01-10T09:00:00Z\",\"appealable\":true}]");
        creditScoreDao.put(row);

        Envelope<ScoreMineView> envelope =
                controller.mine(authenticated("5001", Role.MERCHANT, "trace-002"));

        assertThat(envelope.code()).isZero();
        assertThat(envelope.traceId()).isEqualTo("trace-002");
        assertThat(envelope.data().subjectId()).isEqualTo("m_1");
        assertThat(envelope.data().deductions()).singleElement()
                .satisfies(deduction -> {
                    assertThat(deduction.reason()).isEqualTo("投诉办结扣分");
                    assertThat(deduction.points()).isEqualByComparingTo("-2");
                    assertThat(deduction.appealable()).isTrue();
                });
    }

    @Test
    @DisplayName("GET /cred/score/mine：WORKER 身份定位人员主体")
    void mineResolvesWorkerPerson() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 2L, "81"));

        assertThat(controller.mine(authenticated("5002", Role.WORKER, null)).data().subjectId())
                .isEqualTo("p_2");
    }

    @Test
    @DisplayName("GET /cred/score/mine：账户无档案 → 3006")
    void mineWithoutProfileReturns3006() {
        assertThatThrownBy(() -> controller.mine(authenticated("9999", Role.MERCHANT, null)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND));
    }

    @Test
    @DisplayName("GET /cred/score/mine：缺鉴权上下文 → 2001（不返回任何业务字段）")
    void mineWithoutAuthContextReturns2001() {
        assertThatThrownBy(() -> controller.mine(new MockHttpServletRequest()))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.UNAUTHORIZED));
    }

    @Test
    @DisplayName("GET /cred/score/mine：附带 accountId/subjectId 查询参数不改变结果（不接受身份入参）")
    void mineIgnoresIdentityQueryParameters() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "62"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 999L, "10"));

        MockHttpServletRequest withIdentityParams = authenticated("5001", Role.MERCHANT, null);
        withIdentityParams.addParameter("accountId", "5001");
        withIdentityParams.addParameter("subjectId", "m_999");
        withIdentityParams.addParameter("userId", "999");

        ScoreMineView withParams = controller.mine(withIdentityParams).data();
        ScoreMineView withoutParams = controller.mine(authenticated("5001", Role.MERCHANT, null))
                .data();

        assertThat(withParams).isEqualTo(withoutParams);
        assertThat(withParams.subjectId()).isEqualTo("m_1");
        assertThat(withParams.score()).isEqualByComparingTo("62");
    }

    @Test
    @DisplayName("签名级断言：mine() 只接收请求对象，无任何身份入参声明")
    void mineSignatureHasNoIdentityParameter() throws NoSuchMethodException {
        Method mine = ScoreController.class.getMethod("mine", jakarta.servlet.http.HttpServletRequest.class);

        assertThat(mine.getParameterCount()).isEqualTo(1);
        for (Parameter parameter : mine.getParameters()) {
            assertThat(parameter.getType()).isEqualTo(jakarta.servlet.http.HttpServletRequest.class);
            assertThat(parameter.isAnnotationPresent(RequestParam.class)).isFalse();
            assertThat(parameter.isAnnotationPresent(PathVariable.class)).isFalse();
        }
    }

    @Test
    @DisplayName("路径参数只有 subjectId（CRED-12 不接受主体类型/身份入参）")
    void scoreSignatureOnlyBindsSubjectId() throws NoSuchMethodException {
        Method score = ScoreController.class.getMethod("score", String.class,
                jakarta.servlet.http.HttpServletRequest.class);

        assertThat(score.getParameterCount()).isEqualTo(2);
        assertThat(score.getParameters()[0].getAnnotation(PathVariable.class).value())
                .isEqualTo("subjectId");
    }

    private static MockHttpServletRequest request(String traceId) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (traceId != null) {
            request.addHeader(TraceId.HEADER_NAME, traceId);
        }
        return request;
    }

    private static MockHttpServletRequest authenticated(String accountId, Role role, String traceId) {
        MockHttpServletRequest request = request(traceId);
        request.setAttribute(CredRequests.ATTR_AUTH_CONTEXT,
                new AuthContext(accountId, role, false, "jti-test"));
        return request;
    }
}
