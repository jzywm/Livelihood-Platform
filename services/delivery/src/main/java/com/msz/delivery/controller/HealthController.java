package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.pojo.vo.HealthView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 健康检查（骨架版）：唯一作用是让进程可被探活，不触库、不触 Redis、不承载业务。
 *
 * <p>响应走平台统一信封 {@code Envelope<HealthView>}（07 号 G-14），traceId 沿用网关透传的
 * {@code X-Request-Id}（缺失时留空，不生成）。</p>
 */
@RestController
public class HealthController {

    /** 骨架阶段固定的服务名与状态（依赖可用性由部署环境判定，本接口不伪造）。 */
    private static final String SERVICE_NAME = "delivery";
    private static final String STATUS_OK = "ok";

    /**
     * 健康检查。
     *
     * @param request 当前请求（读取 traceId）
     * @return 统一信封包裹的 {@link HealthView}
     */
    @GetMapping("/health")
    public Envelope<HealthView> health(HttpServletRequest request) {
        return Envelope.ok(new HealthView(SERVICE_NAME, STATUS_OK), DeliveryRequests.traceId(request));
    }
}