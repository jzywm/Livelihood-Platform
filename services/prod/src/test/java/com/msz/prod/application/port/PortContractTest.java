package com.msz.prod.application.port;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.1 验收：两个出向端口只声明只读 / 只提交方法，值类型不可变，三条字段映射只有一个实现。
 *
 * <p>断言口径：</p>
 * <ol>
 *   <li><b>方法集</b>：{@link CreditReadPort} 只有 2 个读取方法、{@link AiReviewPort} 只有 2 个提交 + 1 个轮询；
 *       不出现 {@code insert/update/delete/save/write} 等写方法；</li>
 *   <li><b>三条映射</b>：{@code score} → {@code creditScore}、{@code dims} → {@code creditDims}、
 *       {@code listType} → {@code redblackStatus}，无记录 {@link RedBlackStatus#NONE}；</li>
 *   <li><b>边界 Javadoc</b>：写明「不写对方 / 不落权威数据副本 / 结果不改写商品终态（R-05/C8）」；</li>
 *   <li><b>纯度</b>：端口及其值类型不 import {@code infrastructure}/{@code controller}/{@code pojo.entity}
 *       与任何 HTTP/ORM 框架（G-04/G-05）。</li>
 * </ol>
 */
class PortContractTest {

    private static final Path PORT_DIR = Path.of("src/main/java/com/msz/prod/application/port");

    @Test
    @DisplayName("CreditReadPort 只声明两个读取方法（信用快照 + 红黑榜）")
    void creditPortDeclaresOnlyReadMethods() {
        Set<String> names = declaredNames(CreditReadPort.class);
        assertThat(names).containsExactlyInAnyOrder("findCreditProfile", "findRedBlackStatus");

        assertThat(method(CreditReadPort.class, "findCreditProfile").getReturnType())
                .isEqualTo(Optional.class);
        assertThat(method(CreditReadPort.class, "findCreditProfile").getParameterTypes())
                .containsExactly(String.class);
        assertThat(method(CreditReadPort.class, "findRedBlackStatus").getReturnType())
                .isEqualTo(RedBlackStatus.class);
        assertThat(method(CreditReadPort.class, "findRedBlackStatus").getParameterTypes())
                .containsExactly(String.class);
        assertThat(names).as("端口不得声明写方法").noneMatch(PortContractTest::looksLikeWrite);
    }

    @Test
    @DisplayName("AiReviewPort 只声明提交 + 轮询方法（不等待结果、不写商品状态）")
    void aiPortDeclaresSubmitAndPollMethods() {
        Set<String> names = declaredNames(AiReviewPort.class);
        assertThat(names).containsExactlyInAnyOrder("submitVisionReview", "submitOcr", "findTask");

        assertThat(method(AiReviewPort.class, "submitVisionReview").getReturnType()).isEqualTo(String.class);
        assertThat(method(AiReviewPort.class, "submitVisionReview").getParameterTypes())
                .containsExactly(VisionReviewSubmission.class);
        assertThat(method(AiReviewPort.class, "submitOcr").getReturnType()).isEqualTo(String.class);
        assertThat(method(AiReviewPort.class, "submitOcr").getParameterTypes())
                .containsExactly(OcrSubmission.class);
        assertThat(method(AiReviewPort.class, "findTask").getReturnType()).isEqualTo(Optional.class);
        assertThat(names).noneMatch(PortContractTest::looksLikeWrite);
    }

    @Test
    @DisplayName("score → creditScore、dims → creditDims：CreditProfile 是唯一映射实现")
    void creditProfileIsTheSingleScoreAndDimsMappingPoint() {
        List<CreditDimension> dims = new ArrayList<>(List.of(
                new CreditDimension("基础合规", 0.6, 92),
                new CreditDimension("经营行为", 0.4, 88)));

        CreditProfile profile = CreditProfile.fromSource(90.5, dims);
        dims.add(new CreditDimension("篡改", 0.1, 0));

        assertThat(profile.creditScore()).as("score → creditScore").isEqualTo(90.5);
        assertThat(profile.creditDims())
                .as("dims → creditDims，且防御性复制为不可变列表")
                .containsExactly(new CreditDimension("基础合规", 0.6, 92),
                        new CreditDimension("经营行为", 0.4, 88));

        List<String> componentNames = Arrays.stream(CreditProfile.class.getRecordComponents())
                .map(component -> component.getName())
                .collect(Collectors.toList());
        assertThat(componentNames).containsExactly("creditScore", "creditDims");
        assertThat(CreditProfile.fromSource(90.5, null).creditDims())
                .as("CRED dims 缺失 = 维度缺项（空列表），不是「无信用分」")
                .isEmpty();
    }

    @Test
    @DisplayName("RedBlackItem.listType → redblackStatus，无记录映射 NONE")
    void redBlackStatusMapsListTypeWithNoneFallback() {
        assertThat(RedBlackStatus.fromListType("RED")).isEqualTo(RedBlackStatus.RED);
        assertThat(RedBlackStatus.fromListType("BLACK")).isEqualTo(RedBlackStatus.BLACK);
        assertThat(RedBlackStatus.fromListType(" RED ")).isEqualTo(RedBlackStatus.RED);
        assertThat(RedBlackStatus.fromListType(null))
                .as("无榜单记录 → NONE（不得为 null、不得臆造榜单）")
                .isEqualTo(RedBlackStatus.NONE);
        assertThat(RedBlackStatus.fromListType("")).isEqualTo(RedBlackStatus.NONE);
        assertThat(RedBlackStatus.fromListType("UNKNOWN")).isEqualTo(RedBlackStatus.NONE);
    }

    @Test
    @DisplayName("端口 Javadoc 写明不写对方 / 不落副本 / 不改商品终态（R-05/C8）")
    void portJavadocStatesReadOnlyBoundary() throws IOException {
        for (String fileName : List.of("CreditReadPort.java", "AiReviewPort.java")) {
            String source = read(PORT_DIR.resolve(fileName));
            assertThat(source)
                    .as("%s 必须写明只读/只提交边界", fileName)
                    .contains("不写对方", "不落权威数据副本", "不改写商品终态", "R-05/C8");
        }
        assertThat(read(PORT_DIR.resolve("AiReviewPort.java")))
                .as("AI 结果只标记不决策")
                .contains("AI 只标记不决策");
        assertThat(read(PORT_DIR.resolve("CreditReadPort.java")))
                .as("CRED 是信用数据的唯一权威")
                .contains("唯一权威");
    }

    @Test
    @DisplayName("端口与值类型纯 JDK、不可变，不 import 本服务其它层")
    void portTypesAreImmutableAndLayeringClean() throws IOException {
        for (String fileName : List.of(
                "CreditReadPort.java", "AiReviewPort.java", "CreditProfile.java", "CreditDimension.java",
                "RedBlackStatus.java", "AiTaskStatus.java", "AiTaskResult.java",
                "VisionReviewSubmission.java", "OcrSubmission.java")) {
            String source = read(PORT_DIR.resolve(fileName));
            assertThat(source)
                    .as("%s 不得 import 本服务其它层或 HTTP/ORM 框架（G-04/G-05）", fileName)
                    .doesNotContain("import com.msz.prod.", "import org.springframework",
                            "import org.apache.ibatis", "import org.springframework.web");
        }

        assertThat(CreditProfile.class.isRecord()).isTrue();
        assertThat(CreditDimension.class.isRecord()).isTrue();
        assertThat(AiTaskResult.class.isRecord()).isTrue();
        assertThat(VisionReviewSubmission.class.isRecord()).isTrue();
        assertThat(OcrSubmission.class.isRecord()).isTrue();
        assertThat(RedBlackStatus.class.isEnum()).isTrue();
        assertThat(AiTaskStatus.class.isEnum()).isTrue();

        List<String> images = new ArrayList<>(List.of("oss://a.jpg"));
        VisionReviewSubmission submission = new VisionReviewSubmission(images, "RAW_MATERIAL");
        images.add("oss://b.jpg");
        assertThat(submission.imageKeys()).containsExactly("oss://a.jpg");
    }

    private static boolean looksLikeWrite(String methodName) {
        String lower = methodName.toLowerCase(Locale.ROOT);
        return lower.contains("insert") || lower.contains("update") || lower.contains("delete")
                || lower.contains("save") || lower.contains("write") || lower.contains("remove");
    }

    private static Set<String> declaredNames(Class<?> type) {
        return Arrays.stream(type.getDeclaredMethods())
                .map(method -> method.getName())
                .collect(Collectors.toSet());
    }

    private static java.lang.reflect.Method method(Class<?> type, String name) {
        return Arrays.stream(type.getDeclaredMethods())
                .filter(method -> method.getName().equals(name))
                .findFirst()
                .orElseThrow(() -> new AssertionError(type.getSimpleName() + "#" + name + " 未声明"));
    }

    private static String read(Path path) throws IOException {
        assertThat(path).exists();
        return Files.readString(path, StandardCharsets.UTF_8);
    }
}