package com.msz.trade;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** trade 服务启动类（骨架：只有 /health，业务在 P2 落地）。 */
@SpringBootApplication(scanBasePackages = "com.msz.trade")
public class TradeApplication {

    public static void main(String[] args) {
        SpringApplication.run(TradeApplication.class, args);
    }
}