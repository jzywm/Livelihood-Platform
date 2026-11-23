package com.msz.profile.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.profile.application.profile.HabitRightsService;
import com.msz.profile.application.profile.InMemoryProfileStateDao;
import com.msz.profile.application.profile.ProfileFeedService;
import com.msz.profile.application.profile.ProfileInternalService;
import com.msz.profile.application.profile.ProfileMeService;
import com.msz.profile.application.profile.ProfileRightsService;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.infrastructure.web.InternalTokenFilter;
import com.msz.profile.pojo.entity.Profile;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 4.1 的补充用例（G6 验收返修 B2）：{@code PUT /profile/me} 的 {@code personalized} 开关。
 *
 * <p><b>覆盖的 spec Scenario</b>：spec「关闭或重新开启个性化」——原实现只有
 * {@code POST /profile/me/opt-out}（单向关闭），「重新开启」没有入口；本用例端到端验证：</p>
 * <ul>
 *   <li>opt-out 后 {@code PUT /profile/me {"personalized": true}} → {@code auth_status=ENABLED}，
 *       内部读 {@code personalized} 恢复、{@code feeds} 按剩余权重个性化，审计动作 {@code UPDATE}；</li>
 *   <li>{@code PUT /profile/me {"personalized": false}} → {@code auth_status=DISABLED}，
 *       写 {@code OPT_OUT} 审计，内部读与 {@code /profile/me} 同步降级；</li>
 *   <li>开关与自述可同时提交，且状态变更与审计在同一次事务内（{@link InMemoryProfileStateDao#transactions}）。</li>
 * </ul>
 *
 * <p><b>形态</b>：真实三个控制器 + 真实应用服务 + 内存仓储替身（不连 MySQL，design D10）+
 * 真实鉴权过滤器与全局错误出口。</p>
 */
class ProfilePersonalizationSwitchTest {

    private static final long ACCOUNT = 20260825001L;
    private static final String TRACE_ID = "g6-switch-5f2b9c1e";
    private static final String INTERNAL_TOKEN = "g6-internal-token";
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileStateDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileStateDao();
        mvc = mvcOf(store);
        // 只有一个 MANUAL 来源的标签：按协议 / 自愿默认已授权，因此「个性化是否生效」只由开关决定
        store.seedProfile(profile("ENABLED", "ACTIVE"));
    }

    @Test
    @DisplayName("B2 opt-out 后 PUT personalized=true：重新开启（auth_status=ENABLED、内部读与 feeds 恢复个性化、审计 UPDATE）")
    void putPersonalizedTrueReenablesPersonalization() throws Exception {
        mvc.perform(self(post("/profile/me/opt-out")))
                .andExpect(status().isOk());
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(internalRead().path("personalized").asBoolean()).isFalse();
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("OPT_OUT");

        MvcResult put = mvc.perform(self(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"personalized\":true,\"interests\":[\"茶饮\"]}"))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(put).path("data").path("status").asText()).isEqualTo("UPDATED");
        // 开关与自述同事务提交：状态列与内容列一起生效
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("ENABLED");
        assertThat(store.profileOf(ACCOUNT).getInterests()).isEqualTo("[\"茶饮\"]");
        // 重新开启写 UPDATE 审计（不是 OPT_OUT）
        assertThat(store.audits).hasSize(2);
        assertThat(store.audits.get(1).getAction()).isEqualTo("UPDATE");
        assertThat(store.audits.get(1).getDetail()).isEqualTo("重新开启个性化");

        // 内部读恢复个性化（MANUAL 标签权重仍在）
        JsonNode internal = internalRead();
        assertThat(internal.path("personalized").asBoolean()).isTrue();
        assertThat(internal.path("weights")).hasSize(1);
        assertThat(internal.path("weights").get(0).path("factorCode").asText()).isEqualTo("职业");

        // feeds / guidance 视剩余权重恢复个性化
        JsonNode feeds = json(mvc.perform(self(get("/profile/feeds"))).andExpect(status().isOk())
                .andReturn()).path("data");
        assertThat(feeds.path("personalized").asBoolean()).isTrue();
        JsonNode guidance = json(mvc.perform(self(get("/profile/guidance"))).andExpect(status().isOk())
                .andReturn()).path("data");
        assertThat(guidance.path("personalized").asBoolean()).isTrue();

        // GET /profile/me 的开关同步
        JsonNode me = json(mvc.perform(self(get("/profile/me"))).andExpect(status().isOk())
                .andReturn()).path("data");
        assertThat(me.path("authStatus").asText()).isEqualTo("ENABLED");
    }

    @Test
    @DisplayName("B2 PUT personalized=false：关闭个性化（auth_status=DISABLED、内部读与 /me 降级、审计 OPT_OUT）")
    void putPersonalizedFalseDisablesPersonalization() throws Exception {
        MvcResult put = mvc.perform(self(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"personalized\":false,\"city\":\"保定\"}"))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(json(put).path("data").path("status").asText()).isEqualTo("UPDATED");
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(store.profileOf(ACCOUNT).getCity()).isEqualTo("保定");
        assertThat(store.audits).hasSize(1);
        assertThat(store.audits.get(0).getAction()).isEqualTo("OPT_OUT");
        assertThat(store.audits.get(0).getDetail()).isEqualTo("关闭个性化");

        JsonNode internal = internalRead();
        assertThat(internal.path("personalized").asBoolean()).isFalse();
        assertThat(internal.path("weights")).isEmpty();

        JsonNode me = json(mvc.perform(self(get("/profile/me"))).andExpect(status().isOk())
                .andReturn()).path("data");
        assertThat(me.path("authStatus").asText()).isEqualTo("DISABLED");
        // 关闭个性化不删除标签快照（降级发生在读路径，不破坏数据）
        assertThat(me.path("tags")).hasSize(1);
    }

    @Test
    @DisplayName("B2 缺省 personalized 不改变开关；仅开关的请求也会写入（不是空操作）")
    void omittedPersonalizedKeepsStatusAndSwitchOnlyRequestIsAccepted() throws Exception {
        MvcResult contentOnly = mvc.perform(self(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"city\":\"邯郸\"}"))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(json(contentOnly).path("data").path("status").asText()).isEqualTo("UPDATED");
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).as("缺省不改变状态").isEqualTo("ENABLED");

        MvcResult switchOnly = mvc.perform(self(put("/profile/me"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"personalized\":false}"))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(json(switchOnly).get("code").asInt()).isEqualTo(ErrorCode.OK);
        assertThat(store.profileOf(ACCOUNT).getAuthStatus()).isEqualTo("DISABLED");
        assertThat(store.profileOf(ACCOUNT).getCity()).as("开关请求不覆盖自述").isEqualTo("邯郸");
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileStateDao dao) {
        ProfileInternalService internal = new ProfileInternalService(dao);
        return MockMvcBuilders.standaloneSetup(
                        new ProfileMeController(new ProfileMeService(dao, new ProfileAuditIdSource()),
                                new HabitRightsService(dao, new ProfileAuditIdSource(), accountId -> false)),
                        new ProfileRightsController(
                                new ProfileRightsService(dao, new ProfileAuditIdSource())),
                        new InternalProfileController(internal, null),
                        new ProfileFeedController(new ProfileFeedService(dao, internal)))
                .addFilters(new InternalTokenFilter(INTERNAL_TOKEN))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    /** 统一带上本人身份头与 traceId。 */
    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(ProfileIdentity.USER_ID_HEADER, Long.toString(ACCOUNT))
                .header(TraceId.HEADER_NAME, TRACE_ID);
    }

    /** 真实内部读 POST，返回 {@code data}。 */
    private JsonNode internalRead() throws Exception {
        MvcResult result = mvc.perform(post("/profile/internal/profile")
                        .header(InternalTokenFilter.HEADER_NAME, INTERNAL_TOKEN)
                        .header(TraceId.HEADER_NAME, TRACE_ID)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + ACCOUNT + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return json(result).path("data");
    }

    private static Profile profile(String authStatus, String status) {
        Profile profile = new Profile();
        profile.setAccountId(ACCOUNT);
        profile.setTags("[{\"name\":\"职业\",\"value\":\"餐饮经营者\",\"source\":\"MANUAL\"}]");
        profile.setAuthStatus(authStatus);
        profile.setStatus(status);
        profile.setCreatedAt(T0);
        profile.setUpdatedAt(T0);
        return profile;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}