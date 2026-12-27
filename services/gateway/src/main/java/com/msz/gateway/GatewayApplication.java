package com.msz.gateway;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * 网关服务 GATEWAY · 平台唯一统一入口(M1 初期交付即接管)。
 *
 * <p>技术栈:Spring Boot 3.5 + Spring Cloud Gateway(WebFlux)+ Redis Reactive
 * + Resilience4j;业务无状态。仅为压测数据独立库 {@code perf} 持有只读数据源
 * (design D4 / PRD 34 任务 5.1),不接触任何业务数据库。</p>
 */
@SpringBootApplication
public class GatewayApplication {

    public static void main(String[] args) {
        SpringApplication.run(GatewayApplication.class, args);
    }
}
