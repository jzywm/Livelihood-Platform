package com.msz.delivery.controller;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** 健康检查（骨架版；待接入统一 Envelope 与 traceId）。 */
@RestController
public class HealthController {

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Map.of("code", 0, "message", "ok", "service", "delivery");
    }
}