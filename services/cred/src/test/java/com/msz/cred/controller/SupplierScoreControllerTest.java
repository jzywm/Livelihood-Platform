package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.application.score.SupplierScoreService;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.ScoreDimItem;
import com.msz.cred.pojo.bo.SupplierScoreResult;
import com.msz.cred.pojo.dto.SupplierScoreRequest;
import com.msz.cred.pojo.vo.ScoreDimView;
import com.msz.cred.pojo.vo.SupplierScoreView;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

/**
 * {@link SupplierScoreController} 单测（CRED-15）：路由与报文类型、信封结构、traceId 只透传、
 * 落库值 → 视图映射，以及「内部 Token 不在这里校验」（鉴权归 Filter 层，design D6 + 任务 6.1）。
 *
 * <p>不启 Spring 上下文、不连库：应用用例用 Mockito 替身，控制器按生产签名直接调用
 * （与 {@code ScoreControllerTest} 同风格）。</p>
 */
class SupplierScoreControllerTest {

    private static final String SUPPLIER_ID = "9001";

    private SupplierScoreService supplierScoreService;
    private SupplierScoreController controller;

    @BeforeEach
    void setUp() {
        supplierScoreService = mock(SupplierScoreService.class);
        controller = new SupplierScoreController(supplierScoreService);
    }

    @Test
    @DisplayName("路由契约：POST /cred/score/supplier，报文类型以 Request 结尾（G-10 / C-3）")
    void declaresPostRouteAndRequestPayload() throws NoSuchMethodException {
        Method method = SupplierScoreController.class
                .getMethod("writeBack", SupplierScoreRequest.class,
                        jakarta.servlet.http.HttpServletRequest.class);

        PostMapping mapping = method.getAnnotation(PostMapping.class);
        assertThat(mapping).isNotNull();
        assertThat(mapping.value()).containsExactly("/cred/score/supplier");

        Parameter[] parameters = method.getParameters();
        assertThat(parameters[0].isAnnotationPresent(RequestBody.class)).isTrue();
        assertThat(parameters[0].getType()).isEqualTo(SupplierScoreRequest.class);
        assertThat(parameters[0].getType().getSimpleName()).endsWith("Request");
    }

    @Test
    @DisplayName("回写成功：统一信封 + 落库值回显（score / 四维 dims / trusted / updatedAt）")
    void returnsEnvelopeWithStoredValues() {
        when(supplierScoreService.writeBack(any(), any())).thenReturn(result(true));

        Envelope<SupplierScoreView> envelope = controller.writeBack(request(true), http("trace-9001"));

        assertThat(envelope.code()).isZero();
        assertThat(envelope.traceId()).isEqualTo("trace-9001");
        SupplierScoreView view = envelope.data();
        assertThat(view).isNotNull();
        assertThat(view.supplierId()).isEqualTo(SUPPLIER_ID);
        assertThat(view.score()).isEqualByComparingTo("82.50");
        assertThat(view.trusted()).isTrue();
        assertThat(view.updatedAt()).isEqualTo("2026-11-21T02:30:00Z");
        assertThat(view.dims()).hasSize(4);
        assertThat(view.dims()).extracting(ScoreDimView::name)
                .containsExactly("资质", "履约", "口碑", "贡献");
        assertThat(view.dims()).extracting(ScoreDimView::score)
                .containsExactly(new BigDecimal("90.00"), new BigDecimal("85.50"),
                        new BigDecimal("70.00"), new BigDecimal("60.00"));
    }

    @Test
    @DisplayName("报文原样转交应用用例：不改写 supplierId / score / dims / trusted，并注入写入时间")
    void forwardsRequestVerbatim() {
        when(supplierScoreService.writeBack(any(), any())).thenReturn(result(false));

        controller.writeBack(request(true), http(null));

        ArgumentCaptor<SupplierScoreRequest> requestCaptor =
                ArgumentCaptor.forClass(SupplierScoreRequest.class);
        ArgumentCaptor<LocalDateTime> timeCaptor = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(supplierScoreService).writeBack(requestCaptor.capture(), timeCaptor.capture());

        SupplierScoreRequest forwarded = requestCaptor.getValue();
        assertThat(forwarded.supplierId()).isEqualTo(SUPPLIER_ID);
        assertThat(forwarded.score()).isEqualByComparingTo("82.50");
        assertThat(forwarded.trusted()).isTrue();
        assertThat(forwarded.dims()).hasSize(4);
        assertThat(timeCaptor.getValue()).isNotNull();
    }

    @Test
    @DisplayName("traceId 缺失 → 空串（只读不生成），回写仍受理")
    void missingTraceIdStaysEmpty() {
        when(supplierScoreService.writeBack(any(), any())).thenReturn(result(false));

        Envelope<SupplierScoreView> envelope = controller.writeBack(request(false), http(null));

        assertThat(envelope.traceId()).isEqualTo(TraceId.ABSENT);
    }

    @Test
    @DisplayName("内部 Token 不在控制器校验：无 X-Internal-Token、无 X-User-*、无鉴权上下文属性时照常受理")
    void doesNotValidateInternalTokenInController() {
        when(supplierScoreService.writeBack(any(), any())).thenReturn(result(false));

        MockHttpServletRequest bare = new MockHttpServletRequest("POST", "/cred/score/supplier");
        // 刻意不写任何身份头/内部 Token/鉴权上下文属性：Token 校验归 Filter 层（401 由过滤器写），
        // 控制器若自行判 401，这里就会抛 2001。
        assertThat(bare.getHeader("X-Internal-Token")).isNull();
        assertThat(bare.getAttribute("cred.authContext")).isNull();

        Envelope<SupplierScoreView> envelope = controller.writeBack(request(false), bare);

        assertThat(envelope.code()).isZero();
        assertThat(envelope.data()).isNotNull();
    }

    @Test
    @DisplayName("控制器不持有任何 Token / 鉴权依赖：唯一字段是应用用例，且方法不含 Token 入参")
    void holdsNoTokenOrAuthDependency() {
        List<Field> fields = Arrays.asList(SupplierScoreController.class.getDeclaredFields());
        assertThat(fields).hasSize(1);
        assertThat(fields.get(0).getType()).isEqualTo(SupplierScoreService.class);

        for (Method method : SupplierScoreController.class.getDeclaredMethods()) {
            assertThat(method.getName()).doesNotContain("Token").doesNotContain("Auth");
            for (Parameter parameter : method.getParameters()) {
                assertThat(parameter.getType().getName()).doesNotContain("Token");
            }
        }
    }

    @Test
    @DisplayName("业务异常原样上抛（错误出口唯一归 GlobalExceptionHandler，控制器不自写状态码）")
    void propagatesBusinessException() {
        when(supplierScoreService.writeBack(any(), any()))
                .thenThrow(new CredBusinessException(ErrorCode.PARAM_MISSING, "dims 缺失（1001）"));

        assertThatThrownBy(() -> controller.writeBack(request(false), http("t-1")))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
    }

    // ---------- 夹具 ----------

    private static SupplierScoreRequest request(boolean trusted) {
        return new SupplierScoreRequest(SUPPLIER_ID, new BigDecimal("82.50"), List.of(
                new SupplierScoreRequest.Dim("资质", new BigDecimal("0.30"), new BigDecimal("90.00")),
                new SupplierScoreRequest.Dim("履约", new BigDecimal("0.30"), new BigDecimal("85.50")),
                new SupplierScoreRequest.Dim("口碑", new BigDecimal("0.30"), new BigDecimal("70.00")),
                new SupplierScoreRequest.Dim("贡献", new BigDecimal("0.10"), new BigDecimal("60.00"))),
                trusted);
    }

    private static SupplierScoreResult result(boolean trusted) {
        return new SupplierScoreResult(SUPPLIER_ID, new BigDecimal("82.50"), List.of(
                new ScoreDimItem("资质", new BigDecimal("0.30"), new BigDecimal("90.00")),
                new ScoreDimItem("履约", new BigDecimal("0.30"), new BigDecimal("85.50")),
                new ScoreDimItem("口碑", new BigDecimal("0.30"), new BigDecimal("70.00")),
                new ScoreDimItem("贡献", new BigDecimal("0.10"), new BigDecimal("60.00"))),
                trusted, "2026-11-21T02:30:00Z");
    }

    private static MockHttpServletRequest http(String traceId) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/cred/score/supplier");
        if (traceId != null) {
            request.addHeader(TraceId.HEADER_NAME, traceId);
        }
        return request;
    }
}