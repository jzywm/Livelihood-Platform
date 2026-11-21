package com.msz.cred.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * G-06 域层零框架注解：扫描 {@code com.msz.cred.domain} 下全部源文件，断言:
 * ①没有任何 {@code org.springframework.*} / {@code jakarta.*} / {@code org.apache.ibatis.*} 引用；
 * ②没有上述包的注解（含全限定名与 import 后短名两种写法）。
 *
 * <p>用源文件扫描而不是反射：包内既有枚举/策略/异常，注解一旦出现必先出现在源码 import 中，
 * 扫描不依赖类加载顺序，也不受并发构建的 {@code target/classes} 抖动影响。</p>
 */
class DomainAnnotationTest {

    private static final List<String> FORBIDDEN_PACKAGES =
            List.of("org.springframework", "jakarta", "org.apache.ibatis");

    private static final Pattern ANNOTATION =
            Pattern.compile("@([A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*)");

    @Test
    void domainClassesCarryNoFrameworkAnnotations() throws IOException {
        List<Path> sources = domainSources();

        assertThat(sources).as("domain 下应存在 Java 源文件").isNotEmpty();

        List<String> violations = new ArrayList<>();
        for (Path source : sources) {
            String text = Files.readString(source);
            for (String forbidden : FORBIDDEN_PACKAGES) {
                if (text.contains(forbidden)) {
                    violations.add(source + " 引用了框架包 " + forbidden);
                }
            }
            Matcher matcher = ANNOTATION.matcher(text);
            while (matcher.find()) {
                String annotation = matcher.group(1);
                for (String forbidden : FORBIDDEN_PACKAGES) {
                    if (annotation.startsWith(forbidden)) {
                        violations.add(source + " 使用了框架注解 @" + annotation);
                    }
                }
            }
        }

        assertThat(violations).as("domain 必须是零框架注解的纯 Java 包（G-06）").isEmpty();
    }

    @Test
    void everyDomainSourceBelongsToDomainPackages() throws IOException {
        for (Path source : domainSources()) {
            String text = Files.readString(source);
            assertThat(text)
                    .as("%s 的 package 声明必须在 com.msz.cred.domain 下", source)
                    .contains("package com.msz.cred.domain");
        }
    }

    private static List<Path> domainSources() throws IOException {
        try (Stream<Path> files = Files.walk(domainRoot())) {
            return files
                    .filter(Files::isRegularFile)
                    .filter(path -> path.toString().endsWith(".java"))
                    .toList();
        }
    }

    private static Path domainRoot() {
        Path moduleRelative = Path.of("src/main/java/com/msz/cred/domain");
        return Files.exists(moduleRelative)
                ? moduleRelative
                : Path.of("services/cred/src/main/java/com/msz/cred/domain");
    }
}