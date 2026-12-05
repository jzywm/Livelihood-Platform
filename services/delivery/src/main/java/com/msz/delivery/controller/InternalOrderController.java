package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.delivery.application.order.DeliveryOrderCreationService;
import com.msz.delivery.config.DeliveryProperties;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.dto.InternalOrderCreateRequest;
import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.vo.InternalOrderView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Objects;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * 交易域内部建单端点（{@code POST /delivery/internal/orders}；契约
 * {@code services/delivery/docs/openapi.yaml} 的 {@code x-external-interfaces.endpoints}，
 * 任务 4.1 / 4.2 / 4.3）。
 *
 * <p><b>不进 {@code paths}、不经网关</b>：前端永远不调用本端点；网关对
 * {@code /api/v1/delivery/internal/**} 的拦截保持不变（design D13）。</p>
 *
 * <p><b>鉴权（R14，fail-closed）</b>：请求头 {@value #INTERNAL_TOKEN_HEADER} 必须与
 * {@code delivery.internal-token}（环境变量 {@code DELIVERY_INTERNAL_TOKEN}，E-54）逐字相等；
 * 缺失、不匹配、或服务端未配置（期望值为空）一律 {@code 401 + 2001}，<b>不放行</b>，
 * 也不退化成 404/501/500。比较在进入用例之前完成，鉴权失败不触库、不触 Redis。</p>
 *
 * <p><b>幂等键</b>：{@value #IDEMPOTENCY_KEY_HEADER} 必填，缺失由应用层判 {@code 400 + 1001}；
 * 控制器只做透传，不在这里改写键值。</p>
 *
 * <p><b>薄控制器</b>（07 号 G-04）：不含 SQL、不含业务分支；异常一律抛
 * {@link DeliveryBusinessException}，由 {@link GlobalExceptionHandler} 翻译成
 * {@code Envelope}。{@code traceId} 只读取网关透传值（{@link DeliveryRequests#traceId}），不生成。</p>
 */
@RestController
public class InternalOrderController {

    /** 内部 Token 头名（R14 / E-54，与 ACC / CRED 的既有口径同名）。 */
    public static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    /** 幂等键头名（{@code _common/openapi.yaml} 的 {@code IdempotencyKey} 参数）。 */
    public static final String IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

    private final DeliveryOrderCreationService creationService;
    private final DeliveryProperties properties;

    public InternalOrderController(DeliveryOrderCreationService creationService,
                                   DeliveryProperties properties) {
        this.creationService = Objects.requireNonNull(creationService, "creationService");
        this.properties = Objects.requireNonNull(properties, "properties");
    }

    /**
     * 建单（首次落库 / 同一 {@code tradeOrderId} 重放返回首次结果）。
     *
     * @param internalToken  {@value #INTERNAL_TOKEN_HEADER} 头；缺失/不匹配 → 401
     * @param idempotencyKey {@value #IDEMPOTENCY_KEY_HEADER} 头；缺失 → 400 + 1001
     * @param request        契约 {@code InternalOrderCreateRequest}（七个必填项，坐标必填）
     * @param http           当前请求（只用于读取 traceId）
     * @return 统一信封 + {@link InternalOrderView}（{@code orderId} / {@code status=DELIVERING}）
     */
    @PostMapping("/delivery/internal/orders")
    public Envelope<InternalOrderView> create(
            @RequestHeader(value = INTERNAL_TOKEN_HEADER, required = false) String internalToken,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            @Valid @RequestBody InternalOrderCreateRequest request,
            HttpServletRequest http) {
        requireInternalToken(internalToken);
        DeliveryOrderEntity created = creationService.create(request, idempotencyKey);
        return Envelope.ok(new InternalOrderView(created.getOrderId(), created.getStatus()),
                DeliveryRequests.traceId(http));
    }

    /**
     * 内部 Token 校验（fail-closed）：服务端未配置期望值、头缺失、或值不相等 → {@code 401 + 2001}。
     *
     * @param provided 请求头原值（可为 {@code null}）
     */
    private void requireInternalToken(String provided) {
        String expected = properties.effectiveInternalToken();
        if (expected.isEmpty() || provided == null || !expected.equals(provided)) {
            throw new DeliveryBusinessException(DeliveryErrorCode.UNAUTHORIZED, null,
                    "X-Internal-Token 缺失、不匹配或服务端未配置（fail-closed）");
        }
    }
}