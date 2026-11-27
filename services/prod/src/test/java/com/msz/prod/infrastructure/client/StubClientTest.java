package com.msz.prod.infrastructure.client;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.AiTaskResult;
import com.msz.prod.application.port.AiTaskStatus;
import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.application.support.CreditScores;
import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Profile;

/**
 * 任务 10.3 验收：桩源集的契约一致性与 profile 互斥（{@code IT-11} / {@code SEC-09}）。
 *
 * <p><b>本用例只在 {@code -Pstub} 构建里真正执行</b>：桩类定义在 {@code src/stub/java}，默认构建不编译
 * 该源集，因此这里一律用 {@link Class#forName} 反射访问（测试源码在两种构建下都能编译），默认构建
 * 通过 {@link Assumptions#assumeTrue} 跳过——跳过本身就是「默认产物零桩」的旁证。</p>
 *
 * <p>断言三件事：① 桩标 {@code @Profile("stub")}、生产实现标 {@code @Profile("!stub")}，
 * 同一容器里二者只有一个候选（互斥）；② 桩返回值的字段名 / 嵌套 / 必填性与
 * {@code services/prod/docs/openapi.yaml} 的契约逐条一致（{@code creditScore} 必填且在 0~100，
 * {@code taskId} 满足 AICORE 的 {@code task_} 形态）；③ {@code SEC-09}：桩不伪造契约外字段、
 * 未评级主体不返回假分数。</p>
 */
class StubClientTest {

    private static final String STUB_CREDIT = "com.msz.prod.infrastructure.client.StubCreditClient";

    private static final String STUB_AI = "com.msz.prod.infrastructure.client.StubAiReviewClient";

    /** AICORE 契约 {@code TaskAccepted.taskId} 的形态（{@code task_} + {@code yyyyMM} + 21 位 hex）。 */
    private static final String TASK_ID_PATTERN = "^task_[0-9]{6}[0-9a-f]{21}$";

    private static Class<?> stubCreditClass() {
        return load(STUB_CREDIT);
    }

    private static Class<?> stubAiClass() {
        return load(STUB_AI);
    }

    private static Class<?> load(String name) {
        try {
            return Class.forName(name);
        } catch (ClassNotFoundException e) {
            return null;
        }
    }

    @BeforeEach
    void requiresStubSourceSet() {
        Assumptions.assumeTrue(stubCreditClass() != null && stubAiClass() != null,
                "桩源集只在 -Pstub 构建中编译（默认构建产物零命中，本用例按设计跳过）");
    }

    @Test
    @DisplayName("10.3 互斥：桩 @Profile(stub) / 生产 @Profile(!stub)，同一容器只有一个候选")
    void stubAndProductionImplementationsAreMutuallyExclusive() {
        assertThat(profileOf(stubCreditClass())).as("桩必须标 @Profile(\"stub\")").containsExactly("stub");
        assertThat(profileOf(stubAiClass())).containsExactly("stub");
        assertThat(profileOf(CredClient.class)).as("生产实现必须标 @Profile(\"!stub\")")
                .containsExactly("!stub");
        assertThat(profileOf(AicoreClient.class)).containsExactly("!stub");

        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().setActiveProfiles("stub");
            context.register(stubCreditClass(), stubAiClass(), CredClient.class, AicoreClient.class);
            context.refresh();

            assertThat(context.getBeanNamesForType(CreditReadPort.class))
                    .as("stub profile 下只有桩一个候选").hasSize(1);
            assertThat(context.getBean(CreditReadPort.class).getClass().getSimpleName())
                    .isEqualTo("StubCreditClient");
            assertThat(context.getBeanNamesForType(AiReviewPort.class)).hasSize(1);
            assertThat(context.getBean(AiReviewPort.class).getClass().getSimpleName())
                    .isEqualTo("StubAiReviewClient");
        }
    }

    @Test
    @DisplayName("10.3/IT-11 桩信用分：字段名与嵌套对齐契约（creditScore/creditDims，name/weight/score）")
    void stubCreditProfileMatchesContractShape() throws Exception {
        CreditReadPort stub = (CreditReadPort) stubCreditClass().getDeclaredConstructor().newInstance();

        Optional<CreditProfile> profile = stub.findCreditProfile("s_1");

        assertThat(profile).isPresent();
        assertThat(CreditProfile.class.getRecordComponents())
                .extracting(component -> component.getName())
                .as("PROD 契约字段名（不出现 CRED 的 score/dims）")
                .containsExactly("creditScore", "creditDims");
        assertThat(CreditDimension.class.getRecordComponents())
                .extracting(component -> component.getName())
                .containsExactly("name", "weight", "score");

        double score = profile.get().creditScore();
        assertThat(score).as("MarketItem.creditScore 的 minimum=0 / maximum=100")
                .isBetween(0.0d, 100.0d);
        assertThat(profile.get().creditDims()).isNotEmpty();
        assertThat(profile.get().creditDims()).allSatisfy(dim -> {
            assertThat(dim.name()).as("ScoreDim.name 必填且非空").isNotBlank();
            assertThat(dim.weight()).as("ScoreDim.weight 0~1").isBetween(0.0d, 1.0d);
            assertThat(dim.score()).as("ScoreDim.score 0~100").isBetween(0.0d, 100.0d);
        });
        assertThat(CreditScores.trusted(score))
                .as("桩的 92 分经既有派生口径得到 trusted=true").isTrue();

        assertThat(stub.findCreditProfile("x_unknown"))
                .as("未评级主体不返回假分数（等价 CRED 404，列表侧按 0.0 降级）")
                .isEmpty();
        assertThat(stub.findRedBlackStatus("s_black")).isEqualTo(RedBlackStatus.BLACK);
        assertThat(stub.findRedBlackStatus("s_red")).isEqualTo(RedBlackStatus.RED);
        assertThat(stub.findRedBlackStatus("s_1")).as("无榜单记录映射 NONE").isEqualTo(RedBlackStatus.NONE);
    }

    @Test
    @DisplayName("10.3/IT-11 桩 AICORE：taskId 满足 task_ 形态与长度，状态取合法枚举，必填永不为空")
    void stubAiReviewReturnsContractShapedTaskId() throws Exception {
        AiReviewPort stub = (AiReviewPort) stubAiClass().getDeclaredConstructor().newInstance();

        String visionTaskId = stub.submitVisionReview(
                new com.msz.prod.application.port.VisionReviewSubmission(List.of("oss://a.jpg"), "RAW_MATERIAL"));
        String ocrTaskId = stub.submitOcr(
                new com.msz.prod.application.port.OcrSubmission("cert/a.jpg", "PERMIT"));

        assertThat(visionTaskId).as("TaskAccepted.taskId 形态").matches(TASK_ID_PATTERN).hasSize(32);
        assertThat(ocrTaskId).matches(TASK_ID_PATTERN).hasSize(32);
        assertThat(ocrTaskId).isNotEqualTo(visionTaskId);

        Optional<AiTaskResult> task = stub.findTask(visionTaskId);
        assertThat(task).isPresent();
        assertThat(task.get().taskId()).isEqualTo(visionTaskId);
        assertThat(task.get().status()).isEqualTo(AiTaskStatus.PROCESSING);
        assertThat(stub.findTask("task_unknown")).as("任务不存在按 404 语义返回 empty").isEmpty();

        assertThat(Arrays.stream(AiTaskStatus.values()).map(Enum::name))
                .as("TaskStatus 四值逐字一致")
                .containsExactly("PROCESSING", "SUCCEEDED", "FAILED", "MANUAL_REVIEW");
        assertThat(AiTaskResult.class.getRecordComponents())
                .extracting(component -> component.getName())
                .containsExactly("taskId", "status");
    }

    @Test
    @DisplayName("10.3/SEC-09 桩不引入契约外字段：PROD 契约的推荐/供应商字段在 openapi.yaml 中仍是唯一来源")
    void stubDoesNotInventFieldsOutsideTheContract() throws IOException, ClassNotFoundException {
        String yaml = Files.readString(Path.of("docs", "openapi.yaml"), StandardCharsets.UTF_8);

        assertThat(yaml)
                .as("推荐与供应商卡片依赖的字段必须在 PROD 契约里（桩不新增字段名）")
                .contains("creditScore:", "traceComplete:", "trusted:", "redblackStatus:")
                .doesNotContain("recommendScore", "position:");

        assertThat(fieldsOf("com.msz.prod.pojo.bo.RecommendItem"))
                .as("推荐快照行只承载契约内字段（内部 supplierId 不进响应）")
                .doesNotContain("position", "rank", "recommendReason");

        assertThat(methodsOf(stubCreditClass()))
                .as("桩只实现端口的两个只读方法（不写对方、不加私有口径）")
                .containsExactlyInAnyOrder("findCreditProfile", "findRedBlackStatus");
        assertThat(methodsOf(stubAiClass()))
                .containsExactlyInAnyOrder("submitVisionReview", "submitOcr", "findTask");
    }

    private static List<String> profileOf(Class<?> type) {
        Profile profile = type.getAnnotation(Profile.class);
        assertThat(profile).as("%s 必须声明 @Profile", type.getSimpleName()).isNotNull();
        return List.of(profile.value());
    }

    private static Set<String> fieldsOf(String className) throws ClassNotFoundException {
        return Arrays.stream(Class.forName(className).getDeclaredFields())
                .filter(field -> !java.lang.reflect.Modifier.isStatic(field.getModifiers()))
                .map(Field::getName)
                .collect(java.util.stream.Collectors.toSet());
    }

    private static Set<String> methodsOf(Class<?> type) {
        return Arrays.stream(type.getDeclaredMethods())
                .filter(method -> !method.isSynthetic() && java.lang.reflect.Modifier.isPublic(
                        method.getModifiers()))
                .map(Method::getName)
                .collect(java.util.stream.Collectors.toSet());
    }
}