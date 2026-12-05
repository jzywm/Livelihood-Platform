package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.delivery.application.location.RiderLocationQueryService;
import com.msz.delivery.controller.support.DeliveryCallers;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.vo.RiderRealtimeLocationView;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 买家实时位置端点（{@code GET /delivery/orders/{orderId}/rider-location}；契约
 * {@code services/delivery/docs/openapi.yaml}，任务 5.3 / 5.4）。
 *
 * <p><b>拒绝分支</b>（用例层判定，经 {@link GlobalExceptionHandler} 出信封）：非本单买家
 * {@code 403 + 2002}；订单非 {@code DELIVERING}（含送达、取消）{@code 422 + 3007} 且
 * {@code data.reason=LOCATION_NOT_VISIBLE}，<b>响应体不含任何经纬度</b>（R10 送达即切断）。</p>
 *
 * <p><b>Redis 不可用</b>（任务 5.4）：契约 {@code RiderRealtimeLocation} 没有「不可用」字段，
 * 且禁止新增契约字段；本端点沿用<b>既有信封形状</b>——{@code 200}、{@code code=0}、
 * {@code data=null}、{@code message=位置暂不可用}（不返回 500、不带最后一次位置）。
 * 与「从未上报/TTL 过期」同形，前端按空位置处理并继续轮询。</p>
 *
 * <p><b>SSE</b>：本期只返回一次性 JSON，{@code Accept: text/event-stream} 不影响行为
 * （design D6：开关后置）。</p>
 */
@RestController
public class OrderRiderLocationController {

    /** 实时位置不可读时的文案（任务 5.4；不新增契约字段，借用信封既有 {@code message}）。 */
    public static final String LOCATION_UNAVAILABLE_MESSAGE = "位置暂不可用";

    private final RiderLocationQueryService queryService;

    public OrderRiderLocationController(RiderLocationQueryService queryService) {
        this.queryService = Objects.requireNonNull(queryService, "queryService");
    }

    /**
     * 查询本单骑手实时位置。
     *
     * @param orderId 配送单号（路径参数）
     * @param http    当前请求（读 {@code X-User-Id} 与 traceId）
     * @return 统一信封 + {@link RiderRealtimeLocationView}；位置不可读时 {@code data=null} +
     *         {@code message=位置暂不可用}
     */
    @GetMapping("/delivery/orders/{orderId}/rider-location")
    public Envelope<RiderRealtimeLocationView> riderLocation(@PathVariable("orderId") String orderId,
                                                             HttpServletRequest http) {
        long consumerId = DeliveryCallers.requireUserId(http);
        String traceId = DeliveryRequests.traceId(http);
        Optional<RiderRealtimeLocationView> location = queryService.locate(consumerId, orderId);
        if (location.isEmpty()) {
            return new Envelope<>(ErrorCode.OK, LOCATION_UNAVAILABLE_MESSAGE, null,
                    traceId, Instant.now().toString());
        }
        return Envelope.ok(location.get(), traceId);
    }
}