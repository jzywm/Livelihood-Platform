package com.msz.cred;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.flyway.FlywayAutoConfiguration;

/**
 * 信用档案服务 CRED 的 Spring Boot 装配入口。
 *
 * <p>扫描根固定为 {@code com.msz.cred}：controller / config / application / domain /
 * infrastructure / repository / pojo 均在该包下；领域模型与规则为无注解纯对象，
 * 由 {@code com.msz.cred.config} 下的装配类显式装配。</p>
 *
 * <p>排除 Flyway 自动装配：迁移由 {@code CredConfiguration} 的显式 Flyway Bean 执行，
 * 避免同一数据源上创建两个 Flyway 实例并重复迁移。</p>
 */
@SpringBootApplication(
        scanBasePackages = "com.msz.cred",
        exclude = FlywayAutoConfiguration.class)
public class CredApplication {

    public static void main(String[] args) {
        SpringApplication.run(CredApplication.class, args);
    }
}