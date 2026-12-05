package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.delivery.application.order.RiderOrderStatusService;
import com.msz.delivery.controller.support.DeliveryCallers;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.pojo.dto.RiderOrderStatusRequest;
import com.msz.delivery.pojo.vo.RiderOrderStatusView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Objects;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 骑手取货/送达上报端点（{@code POST /delivery/rider/orders/{orderId}/status}；契约
 * {@code services/delivery/docs/openapi.yaml}，任务 7.1 / 7.2 / 7.3）。
 *
 * <p><b>薄控制器</b>（07 号 G-04）：只做「身份头解析 + 交给用例 + 包信封」，不含状态判定、不触库、
 * 不触 Redis。鉴权与闸门在 {@link RiderOrderStatusService}，异常一律经
 * {@link GlobalExceptionHandler} 翻译：{@code 403 + 2002}（非本单骑手）、
 * {@code 422 + 3007}（{@code STATUS_NOT_ALLOWED} 状态/动作不允许、{@code GEOFENCE_FAILED} 围栏外）。</p>
 *
 * <p>{@code X-User-Id} 缺失/非法 → {@code 401 + 2001}（{@link DeliveryCallers}，fail-closed，R19）；
 * 鉴权失败不进入用例，因而不产生任何事件或状态变更。</p>
 */
@RestController
public class RiderOrderStatusController {

    private final RiderOrderStatusService statusService;

    public RiderOrderStatusController(RiderOrderStatusService statusService) {
        this.statusService = Objects.requireNonNull(statusService, "statusService");
    }

    /**
     * 受理骑手取货/送达上报。
     *
     * @param orderId 配送单号（路径参数）
     * @param request 契约 {@code RiderOrderStatusRequest}（{@code action} 必填：PICKUP / DELIVERED）
     * @param http    当前请求（读 {@code X-User-Id} 与 traceId）
     * @return 统一信封 + {@link RiderOrderStatusView}（上报后的 {@code orderId} + {@code status}）
     */
    @PostMapping("/delivery/rider/orders/{orderId}/status")
    public Envelope<RiderOrderStatusView> report(@PathVariable("orderId") String orderId,
                                                 @Valid @RequestBody RiderOrderStatusRequest request,
                                                 HttpServletRequest http) {
        long riderAccountId = DeliveryCallers.requireUserId(http);
        return Envelope.ok(statusService.report(riderAccountId, orderId, request),
                DeliveryRequests.traceId(http));
    }
}