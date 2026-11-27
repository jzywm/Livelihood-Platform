package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.pojo.vo.HealthView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 健康检查：返回平台统一信封（{@code Envelope<HealthView>}）。
 *
 * <p>返回类型必须为 {@code Envelope<*View>}（07 号 G-14），不再直接返回 {@code Map}；
 * 信封的 {@code traceId} 只从请求头读取，不生成（design D14）。业务端点由后续任务落地。</p>
 */
@RestController
public class HealthController {

    @GetMapping("/health")
    public Envelope<HealthView> health(HttpServletRequest request) {
        return Envelope.ok(new HealthView("prod", "ok"), TraceId.read(request.getHeader(TraceId.HEADER_NAME)));
    }
}