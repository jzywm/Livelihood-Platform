package com.msz.cred.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * 环境变量模板与配置字段一致性：新增/重命名 {@code cred.*} 字段时，
 * {@code .env.example} 必须同步出现对应环境变量行；敏感值只允许占位。
 */
class CredEnvTemplateTest {

    private static final List<String> FRAMEWORK_KEYS =
            List.of("SERVER_PORT", "SPRING_PROFILES_ACTIVE");

    @Test
    void everyCredPropertyHasAnEnvTemplateKey() throws IOException {
        Map<String, String> template = readTemplate();

        for (Field field : CredProperties.class.getDeclaredFields()) {
            if (field.isSynthetic() || Modifier.isStatic(field.getModifiers())) {
                continue;
            }
            String envKey = toEnvKey(field.getName());
            assertThat(template)
                    .as("缺少环境变量模板行: %s（对应字段 %s）", envKey, field.getName())
                    .containsKey(envKey);
        }
    }

    @Test
    void frameworkKeysArePresent() throws IOException {
        Map<String, String> template = readTemplate();

        assertThat(template.keySet()).containsAll(FRAMEWORK_KEYS);
    }

    @Test
    void sensitiveValuesArePlaceholdersOnly() throws IOException {
        Map<String, String> template = readTemplate();

        template.forEach((key, value) -> {
            if (isSensitive(key)) {
                assertThat(value)
                        .as("敏感变量 %s 只允许占位值", key)
                        .satisfiesAnyOf(
                                v -> assertThat(v).isEmpty(),
                                v -> assertThat(v).startsWith("your_"),
                                v -> assertThat(v).isEqualTo("changeme"));
            }
        });
    }

    private static boolean isSensitive(String key) {
        return key.matches(".*(PASSWORD|TOKEN|SECRET|CRYPTO_KEY|HMAC_KEY|ACCESS_KEY_ID).*");
    }

    private static String toEnvKey(String fieldName) {
        String snake = fieldName.replaceAll("([a-z0-9])([A-Z])", "$1_$2");
        return "CRED_" + snake.toUpperCase(Locale.ROOT);
    }

    private static Map<String, String> readTemplate() throws IOException {
        Path path = Path.of(".env.example");
        if (!Files.exists(path)) {
            path = Path.of("services/cred/.env.example");
        }
        Map<String, String> values = new LinkedHashMap<>();
        for (String line : Files.readAllLines(path)) {
            String trimmed = line.trim();
            if (trimmed.isEmpty() || trimmed.startsWith("#") || !trimmed.contains("=")) {
                continue;
            }
            String[] parts = trimmed.split("=", 2);
            values.put(parts[0].trim(), parts[1].trim());
        }
        return values;
    }
}