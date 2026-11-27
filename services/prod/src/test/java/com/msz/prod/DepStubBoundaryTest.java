package com.msz.prod;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 10.4 验收：依赖桩的<b>产物边界</b>（{@code IT-12}）。
 *
 * <p><b>构造性保证</b>（design D6）：桩实现只存在于 {@code services/prod/src/stub/java}，只有
 * {@code -Pstub} 才把该源集编译进 {@code target/classes}；{@code PROD_DEP_STUB} 只在构建/启动层被
 * 翻译成「{@code -Pstub} + {@code spring.profiles.active=stub}」，服务代码里没有「读该变量选实现」
 * 的分支。因此：</p>
 * <ul>
 *   <li><b>默认构建</b>：{@code target/classes} 里 {@code Stub*Client.class} 命中数必须为 {@code 0}；</li>
 *   <li><b>{@code -Pstub} 构建</b>：桩类必须真的被编译进产物（否则「桩可用」只是空话）。</li>
 * </ul>
 *
 * <p>判定「当前是哪种构建」不看环境变量，而看桩源集是否被复制/编译——
 * {@code target/generated-sources/stub} 是 {@code -Pstub} 独有的中间目录。该目录残留时说明上一条
 * 命令是 stub 构建，断言口径随之切换（因此两侧都必须从 {@code clean} 起跑，证据里会注明）。</p>
 */
class DepStubBoundaryTest {

    private static final Path CLASSES = Path.of("target", "classes");

    private static final Path STUB_GENERATED = Path.of("target", "generated-sources", "stub");

    private static final Path CLIENT_PACKAGE = Path.of("target", "classes", "com", "msz", "prod",
            "infrastructure", "client");

    @Test
    @DisplayName("10.4/IT-12 默认构建桩类零命中；-Pstub 构建桩类存在；生产实现两侧都在")
    void stubClassesExistOnlyInStubBuild() throws IOException {
        List<String> stubClasses = stubClassNames();
        boolean stubBuild = Files.isDirectory(STUB_GENERATED);

        assertThat(Files.isDirectory(CLASSES)).as("target/classes 必须已生成（surefire 在 test 阶段之后）").isTrue();
        if (stubBuild) {
            assertThat(stubClasses)
                    .as("-Pstub 构建必须把桩源集编进产物：%s", stubClasses)
                    .contains("StubCreditClient", "StubAiReviewClient");
        } else {
            assertThat(stubClasses)
                    .as("默认（生产）构建产物不得含任何 Stub*Client.class；命中=%s。"
                            + "若刚跑过 -Pstub，请先 mvn clean 再验证", stubClasses)
                    .isEmpty();
        }

        assertThat(Files.exists(CLIENT_PACKAGE.resolve("CredClient.class")))
                .as("生产 CRED 客户端在两种构建里都必须存在（否则默认构建不可用）").isTrue();
        assertThat(Files.exists(CLIENT_PACKAGE.resolve("AicoreClient.class"))).isTrue();
    }

    @Test
    @DisplayName("10.4 服务代码无「读 PROD_DEP_STUB 决定用哪个实现」的分支，也不引用桩类")
    void serviceCodeHasNoStubSwitch() throws IOException {
        List<Path> sources;
        try (Stream<Path> files = Files.walk(Path.of("src", "main", "java"))) {
            sources = files.filter(path -> path.toString().endsWith(".java")).toList();
        }
        assertThat(sources).isNotEmpty();

        List<String> offenders = new ArrayList<>();
        for (Path source : sources) {
            String text = Files.readString(source, StandardCharsets.UTF_8);
            if (text.contains("StubCreditClient") || text.contains("StubAiReviewClient")
                    || text.contains("System.getenv(\"PROD_DEP_STUB\")")
                    || text.contains("\"prod.dep-stub\"")) {
                offenders.add(source.toString());
            }
        }
        assertThat(offenders)
                .as("开关只在构建/启动层生效；服务代码不得按环境变量选实现")
                .isEmpty();
    }

    /** 产物里所有 {@code Stub*Client.class} 的简单类名（含嵌套类，按文件名前缀判定）。 */
    private static List<String> stubClassNames() throws IOException {
        if (!Files.isDirectory(CLASSES)) {
            return List.of();
        }
        List<String> names = new ArrayList<>();
        try (Stream<Path> files = Files.walk(CLASSES)) {
            files.filter(Files::isRegularFile)
                    .map(path -> path.getFileName().toString())
                    .filter(name -> name.startsWith("Stub") && name.endsWith(".class"))
                    .forEach(name -> names.add(name.substring(0, name.length() - ".class".length())
                            .replaceAll("\\$.*$", "")));
        }
        return names;
    }
}