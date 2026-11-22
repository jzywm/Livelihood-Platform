package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.merchant.MerchantProfileService;
import com.msz.profile.application.port.CredCaller;
import com.msz.profile.application.port.CredMerchantArchive;
import com.msz.profile.application.port.CredMerchantSnapshot;
import com.msz.profile.application.port.CredProfilePort;
import com.msz.profile.application.port.CredUnavailableException;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.infrastructure.client.CredProfileClient;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 7.2 的控制器用例（真实 {@code GET /profile/merchants/{merchantId}}）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileMerchantController} + 真实
 * {@link MerchantProfileService} + <b>桩</b> {@link CredProfilePort}（不起 CRED、不连 MySQL，
 * design D10）+ 真实 {@link GlobalExceptionHandler}。信用分与风险等级的派生因此断言的是真实实现。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>正常：档案特征 + CRED 信用分一致（spec「信用分与 CRED 一致」）、按阈值派生 LOW、
 *       来源可查（A-02 / A-07）；</li>
 *   <li>信用分缺失：200 + {@code creditScore=null} + {@code riskLevel=UNKNOWN}，不默认 LOW、
 *       不伪造分数；</li>
 *   <li>未知商户：CRED 明确 404 → {@code 404 + 3006}（spec「未知商户返回 404」）；</li>
 *   <li>未落库：同一商户两次查询随 CRED 分数变化（读时派生），且实现不依赖任何持久化组件；</li>
 *   <li>CRED 不可用 → 500 + 5002，不伪装成 404；商户号非法 → 400 + 1002；缺 {@code X-User-Id}
 *       → 401 + 2001 且不调 CRED。</li>
 * </ul>
 */
class ProfileMerchantControllerTest {

    /** CRED 侧商户号（契约 example 同形）。 */
    private static final String MERCHANT_ID = "m_20260825001";

    /** 本人账户号（ACC {@code account_id}）。 */
    private static final long ACCOUNT = 20260825001L;

    private static final String TRACE_ID = "g5b-merchant-5f2b9c1e";

    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;

    private static final String ROLE_HEADER = "X-User-Role";

    private static final ObjectMapper JSON = new ObjectMapper();

    private StubCredPort port;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        port = new StubCredPort();
        mvc = MockMvcBuilders
                .standaloneSetup(new ProfileMerchantController(new MerchantProfileService(port)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    // ------------------------------------------- Scenario：信用分与 CRED 一致（正常）

    @Test
    @DisplayName("7.2 正常：特征按 CRED 档案聚合、creditScore 取 CRED score、riskLevel=LOW、来源 A-02/A-07")
    void merchantCreditScoreMatchesCredAndRiskLevelIsDerived() throws Exception {
        port.result = Optional.of(snapshot(new BigDecimal("90")));

        MvcResult result = mvc.perform(self(get("/profile/merchants/{merchantId}", MERCHANT_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.merchantId").value(MERCHANT_ID))
                .andExpect(jsonPath("$.data.merchantName").value("张*饭馆"))
                .andExpect(jsonPath("$.data.creditScore").value(90))
                .andExpect(jsonPath("$.data.riskLevel").value("LOW"))
                .andExpect(jsonPath("$.data.updatedAt").value("2026-11-01T10:00:00Z"))
                .andReturn();

        Map<String, String> features = featureSources(json(result).path("data"));
        assertThat(features).containsEntry("经营品类：餐饮", "A-02");
        assertThat(features).containsEntry("营业执照号（脱敏）：91130100**********", "A-02");
        assertThat(features).containsEntry("营业执照有效期至：2030-12-31", "A-02");
        assertThat(features).containsEntry("好评率：95%", "A-02");
        assertThat(features).containsEntry("投诉率：1%", "A-02");
        assertThat(features).containsEntry("处罚记录：警告一次", "A-02");
        assertThat(features).containsEntry("抽检结果：抽检通过", "A-02");
        assertThat(features).containsEntry("异常标签：证照临期", "A-02");
        // 信用分与 CRED /cred/scores 的 score 一致，来源为 A-07
        assertThat(features).containsEntry("信用分：90", "A-07");
        // 身份原样转发给 CRED（X-User-Id / X-User-Role）
        assertThat(port.lastMerchantId).isEqualTo(MERCHANT_ID);
        assertThat(port.lastCaller.accountId()).isEqualTo(Long.toString(ACCOUNT));
        assertThat(port.lastCaller.role()).isEqualTo("MERCHANT");
    }

    // ------------------------------------------------ 信用分缺失（任务要求的第二种情况）

    @Test
    @DisplayName("7.2 信用分缺失：200 + creditScore=null + riskLevel=UNKNOWN，不默认 LOW、不伪造分数")
    void missingCreditScoreDegradesToUnknownWithoutFabricatingScore() throws Exception {
        port.result = Optional.of(snapshot(null));

        MvcResult result = mvc.perform(self(get("/profile/merchants/{merchantId}", MERCHANT_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.creditScore").doesNotExist())
                .andExpect(jsonPath("$.data.riskLevel").value("UNKNOWN"))
                .andReturn();

        JsonNode data = json(result).path("data");
        assertThat(data.get("creditScore").isNull()).as("信用分缺失必须是 null，不能补 0 或 60").isTrue();
        assertThat(data.path("riskLevel").asText()).isNotEqualTo("LOW");
        // 缺失项如实标注 unknown（不编造信用分）
        assertThat(featureSources(data)).containsEntry("信用分：unknown", "A-07");
        // CRED 档案没有更新时间时，updatedAt 用本次读时时刻，不为空
        assertThat(data.path("updatedAt").asText()).isNotBlank();
    }

    // ------------------------------------- Scenario：未知商户返回 404（第三种情况）

    @Test
    @DisplayName("7.2 未知商户：CRED 404 → HTTP 404 + 平台统一 3006，data=null")
    void unknownMerchantReturns404WithPlatformObjectNotFoundCode() throws Exception {
        port.result = Optional.empty();

        MvcResult result = mvc.perform(self(get("/profile/merchants/{merchantId}", MERCHANT_ID)))
                .andExpect(status().isNotFound())
                .andReturn();

        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
        assertThat(body.get("message").asText()).isEqualTo(ErrorCode.message(ErrorCode.OBJECT_NOT_FOUND));
        assertThat(body.get("data").isNull()).isTrue();
        assertThat(port.calls).isEqualTo(1);
    }

    // ------------------------------------------------------------ 未落库（读时派生）

    @Test
    @DisplayName("7.2 未落库：同一商户两次查询随 CRED 分数变化，且实现不依赖 repository/entity（无写库路径）")
    void creditScoreIsReadTimeDerivedAndNeverPersisted() throws Exception {
        port.result = Optional.of(snapshot(new BigDecimal("90")));
        mvc.perform(self(get("/profile/merchants/{merchantId}", MERCHANT_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.creditScore").value(90))
                .andExpect(jsonPath("$.data.riskLevel").value("LOW"));

        // 不重启、不清库：CRED 分数一变，同一商户的下一次查询立即反映（说明本服务没有缓存/落库）
        port.result = Optional.of(snapshot(new BigDecimal("55")));
        mvc.perform(self(get("/profile/merchants/{merchantId}", MERCHANT_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.creditScore").value(55))
                .andExpect(jsonPath("$.data.riskLevel").value("HIGH"));

        // 结构断言：用例 / 控制器 / 装配器都不持有 repository / entity 依赖 → 没有「把信用分写进
        // profile 表」的路径（G6 N4：把装配器也纳入依赖扫描，避免只扫两层留后门）
        assertThat(persistenceDependencies())
                .as("商铺画像读路径不得依赖 repository / pojo.entity（信用分不落库）")
                .isEmpty();
    }

    // ------------------------------------------------- 信用分不落库的结构证据（N4）

    @Test
    @DisplayName("N4 V1 DDL 无 credit_score 列：信用分没有落库载体（读时派生，不缓存）")
    void profileSchemaHasNoCreditScoreColumn() throws IOException {
        String ddl = readDdl();
        assertThat(ddl.toLowerCase(Locale.ROOT))
                .as("V1__profile_schema.sql 不得出现 credit_score / creditScore 列")
                .doesNotContain("credit_score")
                .doesNotContain("credit score");
        // 三张业务表仍然只有画像 / 授权 / 审计
        assertThat(ddl).contains("CREATE TABLE profile", "CREATE TABLE profile_auth",
                "CREATE TABLE profile_audit");
    }

    @Test
    @DisplayName("N4 CredProfilePort 实现只有 GET 调用（无任何写 CRED 的方法 / 请求）")
    void credProfilePortIsReadOnlyAndUsesGetOnly() throws IOException {
        // 端口只有 fetch 一个方法（反射：不靠注释自证）
        assertThat(Arrays.stream(CredProfilePort.class.getDeclaredMethods()).map(Method::getName))
                .containsExactly("fetch");
        // 实现类对外暴露的方法也只有 fetch
        assertThat(Arrays.stream(CredProfileClient.class.getMethods())
                        .filter(method -> method.getDeclaringClass() == CredProfileClient.class)
                        .map(Method::getName))
                .containsExactly("fetch");
        // 实现类的全部方法名不含写语义（save / insert / update / delete / write / persist）
        assertThat(Arrays.stream(CredProfileClient.class.getDeclaredMethods())
                        .map(method -> method.getName().toLowerCase(Locale.ROOT)))
                .noneMatch(name -> name.matches(".*(save|insert|update|delete|write|persist|create).*"));
        // 源码文本：只出现 RestClient.get()，不出现 post / put / delete / patch
        String source = readSource("src/main/java/com/msz/profile/infrastructure/client/"
                + "CredProfileClient.java");
        assertThat(source).as("CRED 客户端必须只有 GET").contains("restClient.get()")
                .doesNotContain(".post(")
                .doesNotContain(".put(")
                .doesNotContain(".delete(")
                .doesNotContain(".patch(")
                .doesNotContain("HttpMethod.POST", "HttpMethod.PUT", "HttpMethod.DELETE");
    }

    // ------------------------------------------------------------ 依赖不可用与入参

    @Test
    @DisplayName("7.2 CRED 不可用：500 + 5002（依赖超时/熔断），不伪装成 404、不静默降级")
    void credUnavailableMapsToDependencyTimeout() throws Exception {
        port.failure = new CredUnavailableException("connection refused");

        MvcResult result = mvc.perform(self(get("/profile/merchants/{merchantId}", MERCHANT_ID)))
                .andExpect(status().isInternalServerError())
                .andReturn();

        JsonNode body = json(result);
        assertThat(body.get("code").asInt()).isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT);
        assertThat(body.get("data").isNull()).isTrue();
    }

    @Test
    @DisplayName("7.2 商户号格式非法 → 400 + 1002，且不调 CRED")
    void malformedMerchantIdIsRejectedBeforeCallingCred() throws Exception {
        MvcResult result = mvc.perform(self(get("/profile/merchants/{merchantId}", "not-a-merchant")))
                .andExpect(status().isBadRequest())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(port.calls).isZero();
    }

    @Test
    @DisplayName("7.2 缺 X-User-Id → 401 + 2001，且不调 CRED")
    void missingUserIdIsRejectedBeforeCallingCred() throws Exception {
        MvcResult result = mvc.perform(get("/profile/merchants/{merchantId}", MERCHANT_ID)
                        .header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(port.calls).isZero();
    }

    // ------------------------------------------------------------------ 夹具

    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT))
                .header(ROLE_HEADER, "MERCHANT")
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    /** CRED 快照夹具：档案字段齐全；{@code score=null} 表示 CRED 无信用分记录。 */
    private static CredMerchantSnapshot snapshot(BigDecimal score) {
        CredMerchantArchive archive = new CredMerchantArchive(
                MERCHANT_ID,
                "张*饭馆",
                "餐饮",
                "91130100**********",
                "2030-12-31",
                List.of("警告一次"),
                List.of("抽检通过"),
                new BigDecimal("0.01"),
                new BigDecimal("0.95"),
                List.of("证照临期"));
        return new CredMerchantSnapshot(
                archive, score, score == null ? null : "2026-11-01T10:00:00Z");
    }

    /** 特征列表 → 「value → source」映射（断言维度值与来源可查）。 */
    private static Map<String, String> featureSources(JsonNode data) {
        Map<String, String> features = new LinkedHashMap<>();
        for (JsonNode feature : data.path("features")) {
            features.put(feature.path("value").asText(), feature.path("source").asText());
        }
        return features;
    }

    /**
     * 收集用例 / 控制器 / 装配器声明依赖里的持久化类型（字段 + 构造参数）。
     *
     * <p>这是「未落库」的可回归结构证据：只要有人给这条读路径注入 Mapper / DAO / entity，
     * 列表立刻非空；与「两次查询随 CRED 变化」的行为证据互补。G6 N4 把
     * {@code MerchantProfileAssembler} 也纳入扫描（它是包私有类，按类名加载）。</p>
     */
    private static List<String> persistenceDependencies() {
        List<Class<?>> types = new ArrayList<>();
        for (Class<?> type : List.of(MerchantProfileService.class, ProfileMerchantController.class,
                assemblerType())) {
            for (Field field : type.getDeclaredFields()) {
                types.add(field.getType());
            }
            for (Constructor<?> constructor : type.getDeclaredConstructors()) {
                types.addAll(Arrays.asList(constructor.getParameterTypes()));
            }
        }
        return types.stream()
                .map(Class::getName)
                .filter(name -> name.startsWith("com.msz.profile.repository")
                        || name.startsWith("com.msz.profile.pojo.entity"))
                .toList();
    }

    /** {@code MerchantProfileAssembler} 是包私有类，本用例按全名加载以纳入依赖扫描。 */
    private static Class<?> assemblerType() {
        try {
            return Class.forName("com.msz.profile.application.merchant.MerchantProfileAssembler");
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException("找不到 MerchantProfileAssembler", e);
        }
    }

    /** 读 V1 迁移脚本（优先 classpath，回落模块源码目录，兼容模块目录 / 仓库根两种工作目录）。 */
    private static String readDdl() throws IOException {
        try (InputStream stream = ProfileMerchantControllerTest.class
                .getResourceAsStream("/db/migration/V1__profile_schema.sql")) {
            if (stream != null) {
                return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            }
        }
        return Files.readString(resolve("src/main/resources/db/migration/V1__profile_schema.sql"));
    }

    /** 读模块内源码文件（用于「只有 GET」这类源码文本断言）。 */
    private static String readSource(String moduleRelative) throws IOException {
        return Files.readString(resolve(moduleRelative));
    }

    private static Path resolve(String moduleRelative) {
        Path direct = Path.of(moduleRelative);
        return Files.exists(direct) ? direct : Path.of("services/profile").resolve(moduleRelative);
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 桩端口：只回结果 / 抛异常，并记录被调参数（验证身份转发与未落库）。 */
    private static final class StubCredPort implements CredProfilePort {

        private Optional<CredMerchantSnapshot> result = Optional.empty();

        private RuntimeException failure;

        private int calls;

        private String lastMerchantId;

        private CredCaller lastCaller;

        @Override
        public Optional<CredMerchantSnapshot> fetch(String merchantId, CredCaller caller) {
            calls++;
            lastMerchantId = merchantId;
            lastCaller = caller;
            if (failure != null) {
                throw failure;
            }
            return result;
        }
    }
}