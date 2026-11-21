package com.msz.delivery;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** delivery 服务启动类（骨架：只有 /health，业务在 P2 落地）。 */
@SpringBootApplication(scanBasePackages = "com.msz.delivery")
public class DeliveryApplication {

    public static void main(String[] args) {
        SpringApplication.run(DeliveryApplication.class, args);
    }
}