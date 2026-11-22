package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ApiConventions;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.InMemoryProfileAuthDao;
import com.msz.profile.application.profile.ProfileFeedService;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAuth;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 7.1 的控制器用例（真实 {@code GET /profile/feeds} 与 {@code GET /profile/guidance}）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileFeedController} + 真实
 * {@link ProfileFeedService} + 真实 {@link ProfileInternalService}（未成年标识口径）+
 * 内存 {@link InMemoryProfileAuthDao}（不连 MySQL，design D10）+ 真实 {@link GlobalExceptionHandler}。
 * 模板与排序是代码常量（design D6），因此断言的是<b>真实排序结果</b>，不是替身。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>按「角色 + 画像权重」排序：同角色模板优先、命中画像维度者靠前；{@code personalized=true}；</li>
 *   <li>关闭个性化 → 角色通用顺序、{@code personalized=false}（spec「关闭个性化返回通用信息流」）；</li>
 *   <li>分页夹紧：{@code pageSize} 超上限按 {@link ApiConventions#MAX_PAGE_SIZE} 返回，
 *       不报错、不超量；分页切片正确（spec「分页超出上限被夹紧」）；</li>
 *   <li>未授权（已撤回）来源的标签不进入画像权重 → 不回退成个性化排序；</li>
 *   <li>使用引导：排序口径一致、{@code personalized} 如实、不分页（契约未定义）；</li>
 *   <li>缺 {@code X-User-Id} → {@code 401 + 2001}。</li>
 * </ul>
 */
class ProfileFeedControllerTest {

    /** 本人账户号（ACC {@code account_id}）。 */
    private static final long ACCOUNT = 20260825001L;
    private static final String TRACE_ID = "g5a-feed-5f2b9c1e";
    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;
    private static final String ROLE_HEADER = "X-User-Role";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileAuthDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileAuthDao();
        mvc = mvcOf(store);
    }

    // -------------------------------------------------- 角色 + 画像权重排序（个性化）

    @Test
    @DisplayName("7.1 GET /profile/feeds：角色模板优先、命中品类偏好者最前、personalized=true、total/page/pageSize 如实")
    void feedsOrderByRoleThenProfileWeight() throws Exception {
        store.seedProfile(profile("ENABLED", "ACTIVE", catalogTag()));
        store.seedAuth(auth("BEHAVIOR", true));

        MvcResult result = mvc.perform(self(get("/profile/feeds")).header(ROLE_HEADER, "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.personalized").value(true))
                .andExpect(jsonPath("$.data.total").value(9))
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.pageSize").value(ApiConventions.DEFAULT_PAGE_SIZE))
                .andReturn();

        JsonNode list = json(result).path("data").path("list");
        assertThat(list).hasSize(9);
        // 商户口径的模板排在最前（角色分优先）；其中命中「品类偏好」的抽检公示排第一
        assertThat(feedIds(list).subList(0, 3)).containsExactly(
                "feed_merchant_inspection", "feed_merchant_policy", "feed_merchant_health_cert");
        // 非本角色但命中画像维度的模板，排在本角色模板之后
        assertThat(feedIds(list).get(3)).isEqualTo("feed_supplier_qualification");
        // 条目字段齐全，且没有伪造发布时间
        assertThat(list.get(0).path("type").asText()).isEqualTo("INDUSTRY");
        assertThat(list.get(0).path("title").asText()).isNotEmpty();
        assertThat(list.get(0).path("publishedAt").isNull()).isTrue();
        // design D5 的审计写入点不含 feeds：读信息流不写审计
        assertThat(store.audits).isEmpty();
    }

    @Test
    @DisplayName("7.1 角色不同则顺序不同：WORKER 先看招工/培训，商户模板不再占最前")
    void feedsDependOnRole() throws Exception {
        store.seedProfile(profile("ENABLED", "ACTIVE", catalogTag()));
        store.seedAuth(auth("BEHAVIOR", true));

        MvcResult result = mvc.perform(self(get("/profile/feeds")).header(ROLE_HEADER, "WORKER"))
                .andExpect(status().isOk())
                .andReturn();

        List<String> ids = feedIds(json(result).path("data").path("list"));
        assertThat(ids.subList(0, 2)).containsExactly("feed_worker_job", "feed_worker_training");
        assertThat(ids.get(2)).as("非本角色模板里命中画像维度者排在其后").isEqualTo("feed_merchant_inspection");
    }

    @Test
    @DisplayName("7.1 关闭个性化：返回角色通用信息流且 personalized=false，画像权重不参与排序")
    void feedsFallBackToGenericWhenOptedOut() throws Exception {
        store.seedProfile(profile("DISABLED", "ACTIVE", catalogTag()));
        store.seedAuth(auth("BEHAVIOR", true));

        MvcResult result = mvc.perform(self(get("/profile/feeds")).header(ROLE_HEADER, "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.personalized").value(false))
                .andReturn();

        List<String> ids = feedIds(json(result).path("data").path("list"));
        // 纯角色排序：商户口径按模板声明顺序，命中画像维度的抽检公示不再置顶
        assertThat(ids.subList(0, 3)).containsExactly(
                "feed_merchant_policy", "feed_merchant_health_cert", "feed_merchant_inspection");
    }

    @Test
    @DisplayName("7.1 未授权（已撤回）来源的标签不进入画像：personalized=false 且不产生维度加权")
    void revokedSourceTagsAreFilteredOut() throws Exception {
        store.seedProfile(profile("ENABLED", "ACTIVE", catalogTag()));
        store.seedAuth(auth("BEHAVIOR", false)); // 撤回行为数据授权

        MvcResult result = mvc.perform(self(get("/profile/feeds")).header(ROLE_HEADER, "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.personalized").value(false))
                .andReturn();

        List<String> ids = feedIds(json(result).path("data").path("list"));
        assertThat(ids.subList(0, 3)).containsExactly(
                "feed_merchant_policy", "feed_merchant_health_cert", "feed_merchant_inspection");
    }

    // ------------------------------------------------------------------ 分页夹紧

    @Test
    @DisplayName("7.1 pageSize 超上限被夹紧：要 999 条 → 按上限 100 返回，不报错、不超量")
    void feedsClampOversizedPageSize() throws Exception {
        store.seedProfile(profile("ENABLED", "ACTIVE", catalogTag()));
        store.seedAuth(auth("BEHAVIOR", true));

        MvcResult result = mvc.perform(self(get("/profile/feeds"))
                        .header(ROLE_HEADER, "MERCHANT")
                        .param("page", "1")
                        .param("pageSize", "999"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode data = json(result).path("data");
        // openapi.yaml 的 pageSize 上限是字面 100：期望值写死，不与实现常量互相自证
        assertThat(data.path("pageSize").asInt()).isEqualTo(100);
        assertThat(data.path("list")).as("不超量：模板总量不足上限").hasSize(9);
        assertThat(data.path("total").asInt()).isEqualTo(9);
    }

    @Test
    @DisplayName("7.1 分页切片正确：pageSize=2&page=3 返回第 5~6 条")
    void feedsSliceByPage() throws Exception {
        store.seedProfile(profile("DISABLED", "ACTIVE", catalogTag()));

        MvcResult first = mvc.perform(self(get("/profile/feeds"))
                        .header(ROLE_HEADER, "MERCHANT")
                        .param("page", "1")
                        .param("pageSize", "2"))
                .andExpect(status().isOk())
                .andReturn();
        MvcResult third = mvc.perform(self(get("/profile/feeds"))
                        .header(ROLE_HEADER, "MERCHANT")
                        .param("page", "3")
                        .param("pageSize", "2"))
                .andExpect(status().isOk())
                .andReturn();

        List<String> all = feedIds(json(first).path("data").path("list"));
        assertThat(all).containsExactly("feed_merchant_policy", "feed_merchant_health_cert");
        JsonNode thirdPage = json(third).path("data");
        assertThat(thirdPage.path("page").asInt()).isEqualTo(3);
        assertThat(thirdPage.path("pageSize").asInt()).isEqualTo(2);
        assertThat(feedIds(thirdPage.path("list")))
                .as("第 3 页是排序后的第 5~6 条")
                .containsExactly("feed_worker_training", "feed_consumer_age_care");
    }

    // ------------------------------------------------------------ 使用引导（7.1 同源）

    @Test
    @DisplayName("7.1 GET /profile/guidance：按角色 + 画像权重排序、personalized 如实、契约未定义分页故不分页")
    void guidanceOrderByRoleAndWeight() throws Exception {
        store.seedProfile(profile("ENABLED", "ACTIVE", jobTag()));
        store.seedAuth(auth("MANUAL", true));

        MvcResult result = mvc.perform(self(get("/profile/guidance")).header(ROLE_HEADER, "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.personalized").value(true))
                .andReturn();

        JsonNode data = json(result).path("data");
        JsonNode items = data.path("items");
        assertThat(items).hasSize(6);
        assertThat(items.get(0).path("guidanceId").asText()).isEqualTo("gd_merchant_onboarding");
        assertThat(items.get(0).path("steps")).hasSize(3);
        assertThat(items.get(0).path("targetRoute").asText()).isEqualTo("/manage/shop");
        // 契约未定义分页：响应不得出现 total / page / pageSize
        assertThat(data.has("total")).isFalse();
        assertThat(data.has("page")).isFalse();
        assertThat(data.has("pageSize")).isFalse();
    }

    @Test
    @DisplayName("7.1 关闭个性化时引导同样是通用顺序且 personalized=false")
    void guidanceFallsBackWhenOptedOut() throws Exception {
        store.seedProfile(profile("DISABLED", "ACTIVE", jobTag()));

        MvcResult result = mvc.perform(self(get("/profile/guidance")).header(ROLE_HEADER, "MERCHANT"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.personalized").value(false))
                .andReturn();

        JsonNode items = json(result).path("data").path("items");
        assertThat(items.get(0).path("guidanceId").asText())
                .as("纯角色顺序：商户口径按模板声明顺序").isEqualTo("gd_merchant_onboarding");
    }

    // ------------------------------------------------------------------------ 鉴权

    @Test
    @DisplayName("7.1 缺 X-User-Id：feeds / guidance 都 401 + 2001")
    void missingUserIdReturnsUnauthorizedForBothEndpoints() throws Exception {
        for (String path : List.of("/profile/feeds", "/profile/guidance")) {
            MvcResult result = mvc.perform(get(path).header(TraceId.HEADER_NAME, TRACE_ID))
                    .andExpect(status().isUnauthorized())
                    .andReturn();
            assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
            assertThat(json(result).get("data").isNull()).isTrue();
        }
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileAuthDao dao) {
        ProfileFeedService service = new ProfileFeedService(dao, new ProfileInternalService(dao));
        return MockMvcBuilders.standaloneSetup(new ProfileFeedController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT)).header(TraceId.HEADER_NAME, TRACE_ID);
    }

    /** 画像行（标签快照按契约 {@code ProfileTag} 形态：name / value / source）。 */
    private static Profile profile(String authStatus, String status, String tagsJson) {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setTags(tagsJson);
        profile.setAuthStatus(authStatus);
        profile.setStatus(status);
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static ProfileAuth auth(String source, boolean authorized) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAuthId(1L);
        auth.setAccountId(ACCOUNT);
        auth.setSourceType(source);
        auth.setAuthorized(authorized);
        auth.setCreatedAt(T0);
        auth.setUpdatedAt(T0);
        return auth;
    }

    /** 只有一个「品类偏好」标签（来源 BEHAVIOR，可撤回）。 */
    private static String catalogTag() {
        return "[{\"name\":\"品类偏好\",\"value\":\"食材\",\"source\":\"BEHAVIOR\"}]";
    }

    /** 只有一个「职业」标签（来源 MANUAL，主动完善，按自愿视为已授权）。 */
    private static String jobTag() {
        return "[{\"name\":\"职业\",\"value\":\"餐饮经营者\",\"source\":\"MANUAL\"}]";
    }

    private static List<String> feedIds(JsonNode list) {
        List<String> ids = new ArrayList<>();
        list.forEach(item -> ids.add(item.path("feedId").asText()));
        return ids;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}