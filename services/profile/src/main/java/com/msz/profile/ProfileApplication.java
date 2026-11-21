package com.msz.profile;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** profile 服务启动类（骨架：只有 /health，业务在 P2 落地）。 */
@SpringBootApplication(scanBasePackages = "com.msz.profile")
public class ProfileApplication {

    public static void main(String[] args) {
        SpringApplication.run(ProfileApplication.class, args);
    }
}