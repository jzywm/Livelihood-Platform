package com.msz.prod;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** prod 服务启动类（骨架：只有 /health，业务在 P2 落地）。 */
@SpringBootApplication(scanBasePackages = "com.msz.prod")
public class ProdApplication {

    public static void main(String[] args) {
        SpringApplication.run(ProdApplication.class, args);
    }
}