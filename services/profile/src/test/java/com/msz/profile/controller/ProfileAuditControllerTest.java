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
import com.msz.profile.application.profile.InMemoryProfileAuditDao;
import com.msz.profile.application.profile.InMemoryProfileAuthDao;
import com.msz.profile.application.profile.ProfileAuditQueryService;
import com.msz.profile.application.profile.ProfileAuthService;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.application.support.ProfileIdentity;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.repository.ProfileAuditDao;
import com.msz.profile.repository.ProfileAuditMapper;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * 任务 5.2 的控制器用例（真实 {@code GET /profile/audit} 端点）。
 *
 * <p><b>测试形态</b>：{@code standaloneSetup} + 真实 {@link ProfileAuditController} + 真实
 * {@link ProfileAuditQueryService} + 内存 {@link InMemoryProfileAuditDao}（不连 MySQL，design D10）+
 * 真实 {@link GlobalExceptionHandler}。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>分页：{@code created_at} 倒序（不按写入顺序）、{@code total/page/pageSize} 如实、
 *       {@code auditId} 带 {@code aud_} 前缀、{@code at} 为 ISO-8601 UTC 文本；</li>
 *   <li>夹紧：{@code pageSize} 超上限按 {@link ApiConventions#MAX_PAGE_SIZE} 返回，<b>不报错、不超量</b>
 *       （查 130 条、要 999 条 → 只回 100 条）；</li>
 *   <li>越权：query {@code accountId} 指向他人 → {@code 403 + 2002}，响应 {@code data=null}；</li>
 *   <li>未登录：缺 {@code X-User-Id} → {@code 401 + 2001}；</li>
 *   <li><b>审计表无 UPDATE / DELETE 路径</b>：Mapper 只声明 INSERT/SELECT、DAO 只有
 *       {@code insert/selectPage/countByAccountId}、路由表上 {@code /profile/audit} 只映射 GET。</li>
 * </ul>
 */
class ProfileAuditControllerTest {

    /** 本人账户号（ACC {@code account_id}）。 */
    private static final long ACCOUNT = 20260825001L;
    /** 他人账户号（越权用例）。 */
    private static final long OTHER_ACCOUNT = 20260825002L;
    private static final String TRACE_ID = "g5a-audit-5f2b9c1e";
    private static final String USER_ID = ProfileIdentity.USER_ID_HEADER;
    private static final LocalDateTime T0 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryProfileAuditDao store;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        store = new InMemoryProfileAuditDao();
        mvc = mvcOf(store);
    }

    // ---------------------------------------------------------------- 分页与排序

    @Test
    @DisplayName("5.2 GET /profile/audit：created_at 倒序、total/page/pageSize 如实、aud_ 前缀、at 为 ISO-8601")
    void pagesInCreatedAtDescendingOrder() throws Exception {
        // 故意不按时间顺序写入：断言排序来自 created_at，而不是插入顺序
        store.seed(audit(3L, ACCOUNT, "DELETE", "删除画像", T0.plusMinutes(2)));
        store.seed(audit(1L, ACCOUNT, "VIEW", "查看画像", T0));
        store.seed(audit(2L, ACCOUNT, "AUTH", "撤回行为数据授权", T0.plusMinutes(1)));
        store.seed(audit(9L, OTHER_ACCOUNT, "VIEW", "他人画像", T0.plusMinutes(5)));

        MvcResult result = mvc.perform(self(get("/profile/audit"))
                        .param("page", "1")
                        .param("pageSize", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(ErrorCode.OK))
                .andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.pageSize").value(2))
                .andExpect(jsonPath("$.data.list.length()").value(2))
                .andReturn();

        JsonNode list = json(result).path("data").path("list");
        assertThat(list.get(0).path("auditId").asText()).isEqualTo("aud_3");
        assertThat(list.get(0).path("action").asText()).isEqualTo("DELETE");
        assertThat(list.get(0).path("detail").asText()).isEqualTo("删除画像");
        assertThat(list.get(0).path("at").asText()).isEqualTo("2026-09-01T10:02:00Z");
        assertThat(list.get(1).path("auditId").asText()).as("第二条是次新的 AUTH").isEqualTo("aud_2");
        // 他人的审计不出现在本人列表里
        assertThat(list.toString()).doesNotContain("他人画像");

        // 第二页
        MvcResult second = mvc.perform(self(get("/profile/audit"))
                        .param("page", "2")
                        .param("pageSize", "2"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode secondList = json(second).path("data").path("list");
        assertThat(secondList).hasSize(1);
        assertThat(secondList.get(0).path("auditId").asText()).isEqualTo("aud_1");
    }

    @Test
    @DisplayName("5.2 pageSize 超上限被夹紧：查 130 条、要 999 条 → 只回 100 条（上限），不报错不超量")
    void clampsOversizedPageSizeToPlatformMaximum() throws Exception {
        for (int i = 0; i < 130; i++) {
            store.seed(audit(i + 1L, ACCOUNT, "VIEW", "查看画像",
                    T0.minusSeconds(i)));
        }

        MvcResult result = mvc.perform(self(get("/profile/audit"))
                        .param("page", "1")
                        .param("pageSize", "999"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode data = json(result).path("data");
        // openapi.yaml 的 pageSize 上限是字面 100：这里写死期望值，避免用被夹紧实现自身的常量自证
        assertThat(data.path("pageSize").asInt()).isEqualTo(100);
        assertThat(data.path("list")).hasSize(100);
        assertThat(data.path("total").asInt()).isEqualTo(130);
        assertThat(data.path("page").asInt()).isEqualTo(ApiConventions.DEFAULT_PAGE);
    }

    @Test
    @DisplayName("5.2 分页参数缺失回落默认值、page<1 夹紧为 1")
    void fallsBackToDefaultPaging() throws Exception {
        store.seed(audit(1L, ACCOUNT, "OPT_OUT", "关闭个性化", T0));

        MvcResult result = mvc.perform(self(get("/profile/audit")))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode data = json(result).path("data");
        assertThat(data.path("page").asInt()).isEqualTo(ApiConventions.DEFAULT_PAGE);
        assertThat(data.path("pageSize").asInt()).isEqualTo(ApiConventions.DEFAULT_PAGE_SIZE);

        MvcResult zeroPage = mvc.perform(self(get("/profile/audit")).param("page", "0"))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(json(zeroPage).path("data").path("page").asInt()).isEqualTo(1);
    }

    // -------------------------------------------------------------------- 越权 / 未登录

    @Test
    @DisplayName("5.2 越权：accountId=他人 → 403 + 2002，data=null（不返回任何审计记录）")
    void foreignAccountReturnsForbidden() throws Exception {
        store.seed(audit(1L, OTHER_ACCOUNT, "VIEW", "他人画像", T0));

        MvcResult result = mvc.perform(self(get("/profile/audit"))
                        .param("accountId", Long.toString(OTHER_ACCOUNT)))
                .andExpect(status().isForbidden())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(json(result).get("data").isNull()).isTrue();
    }

    @Test
    @DisplayName("5.2 缺 X-User-Id：401 + 2001")
    void missingUserIdReturnsUnauthorized() throws Exception {
        MvcResult result = mvc.perform(get("/profile/audit").header(TraceId.HEADER_NAME, TRACE_ID))
                .andExpect(status().isUnauthorized())
                .andReturn();

        assertThat(json(result).get("code").asInt()).isEqualTo(ErrorCode.UNAUTHORIZED);
        assertThat(json(result).get("data").isNull()).isTrue();
    }

    // -------------------------------------------------- 审计表无 UPDATE / DELETE 路径

    @Test
    @DisplayName("5.2 审计表无修改路径：Mapper 只有 INSERT/SELECT、DAO 只有 insert/selectPage/count、路由只有 GET")
    void auditTableHasNoUpdateOrDeletePath() {
        // ① Mapper 层：不得出现 @Update / @Delete，SQL 只能是 INSERT / SELECT
        for (Method method : ProfileAuditMapper.class.getDeclaredMethods()) {
            assertThat(method.getAnnotation(Update.class))
                    .as("审计 Mapper 不得声明 UPDATE：%s", method.getName()).isNull();
            assertThat(method.getAnnotation(Delete.class))
                    .as("审计 Mapper 不得声明 DELETE：%s", method.getName()).isNull();
            assertThat(method.isAnnotationPresent(Insert.class)
                    || method.isAnnotationPresent(Select.class))
                    .as("审计 Mapper 只能 INSERT / SELECT：%s", method.getName()).isTrue();
        }

        // ② DAO 层：没有任何 update/delete/remove 形态的方法（只增不改）
        List<String> daoMethods = new ArrayList<>();
        for (Method method : ProfileAuditDao.class.getDeclaredMethods()) {
            daoMethods.add(method.getName());
        }
        assertThat(daoMethods).containsExactlyInAnyOrder(
                "insert", "selectPage", "countByAccountId");
        assertThat(daoMethods).noneMatch(name -> {
            String lower = name.toLowerCase(Locale.ROOT);
            return lower.startsWith("update") || lower.startsWith("delete") || lower.startsWith("remove");
        });

        // ③ 路由层：/profile/audit 只映射 GET，没有任何修改动词
        MockMvc mvc = MockMvcBuilders.standaloneSetup(
                        new ProfileAuditController(new ProfileAuditQueryService(store)),
                        new ProfileAuthController(new ProfileAuthService(
                                new InMemoryProfileAuthDao(), new ProfileAuditIdSource())))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
        WebApplicationContext context = mvc.getDispatcherServlet().getWebApplicationContext();
        assertThat(context).isNotNull();
        RequestMappingHandlerMapping mapping = context
                .getBeansOfType(RequestMappingHandlerMapping.class).values().iterator().next();
        Map<String, Set<RequestMethod>> routes = new LinkedHashMap<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry : mapping.getHandlerMethods().entrySet()) {
            for (String pattern : entry.getKey().getPatternValues()) {
                routes.computeIfAbsent(pattern, key -> new LinkedHashSet<>())
                        .addAll(entry.getKey().getMethodsCondition().getMethods());
            }
        }
        assertThat(routes.get("/profile/audit")).containsExactly(RequestMethod.GET);
        assertThat(routes.get("/profile/auth")).containsExactly(RequestMethod.PUT);
    }

    // ------------------------------------------------------------------ 夹具

    private static MockMvc mvcOf(InMemoryProfileAuditDao dao) {
        return MockMvcBuilders.standaloneSetup(
                        new ProfileAuditController(new ProfileAuditQueryService(dao)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private static MockHttpServletRequestBuilder self(MockHttpServletRequestBuilder builder) {
        return builder.header(USER_ID, Long.toString(ACCOUNT)).header(TraceId.HEADER_NAME, TRACE_ID);
    }

    private static ProfileAudit audit(long auditId, long accountId, String action,
                                      String detail, LocalDateTime createdAt) {
        ProfileAudit audit = new ProfileAudit();
        audit.setAuditId(auditId);
        audit.setAccountId(accountId);
        audit.setAction(action);
        audit.setDetail(detail);
        audit.setCreatedAt(createdAt);
        return audit;
    }

    private static JsonNode json(MvcResult result) throws Exception {
        return JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}