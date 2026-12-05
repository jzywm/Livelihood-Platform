package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.delivery.application.location.RiderLocationService;
import com.msz.delivery.controller.support.DeliveryCallers;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.dto.RiderLocationRequest;
import com.msz.delivery.pojo.vo.RiderLocationAckView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Objects;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 骑手位置心跳端点（{@code POST /delivery/rider/location}；契约
 * {@code services/delivery/docs/openapi.yaml}，任务 5.1）。
 *
 * <p><b>薄控制器</b>（07 号 G-04）：只做「身份头解析 + 交给用例 + 包信封」，不含状态判定、不触库、
 * 不触 Redis。授权与状态闸门在 {@link RiderLocationService} 内，异常一律经
 * {@link GlobalExceptionHandler} 翻译：{@code 403 + 2002}（非本单骑手）、{@code 422 + 3007}
 * （订单非 {@code DELIVERING}，{@code reason=STATUS_NOT_ALLOWED}）、{@code 429 + 2004}
 * （去重窗口内重复心跳）。</p>
 *
 * <p>{@code X-User-Id} 缺失/非法 → {@code 401 + 2001}（{@link DeliveryCallers}，fail-closed）；
 * 鉴权失败不进入用例。</p>
 */
@RestController
public class RiderLocationController {

    private final RiderLocationService locationService;

    public RiderLocationController(RiderLocationService locationService) {
        this.locationService = Objects.requireNonNull(locationService, "locationService");
    }

    /**
     * 受理骑手位置心跳（实时位置 + 轨迹入链）。
     *
     * @param request 契约 {@code RiderLocationReport}（{@code orderId}/{@code lng}/{@code lat} 必填）
     * @param http    当前请求（读 {@code X-User-Id} 与 traceId）
     * @return 统一信封 + {@link RiderLocationAckView}（{@code orderId} + 服务端 {@code acceptedAt}）
     */
    @PostMapping("/delivery/rider/location")
    public Envelope<RiderLocationAckView> report(@Valid @RequestBody RiderLocationRequest request,
                                                 HttpServletRequest http) {
        long riderAccountId = DeliveryCallers.requireUserId(http);
        return Envelope.ok(locationService.report(riderAccountId, request),
                DeliveryRequests.traceId(http));
    }
}