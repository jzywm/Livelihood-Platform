package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.supplier.SupplierAccountQuery;
import com.msz.prod.infrastructure.web.InternalTokenFilter;
import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import com.msz.prod.support.FakeSupplierBindingMapper;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 7.1 验收：卖家账户权威映射内部读
 * {@code GET /prod/internal/suppliers/{supplierId}/account}（契约口径 C-19 / design D5）。
 *
 * <p><b>为什么走 MockMvc 而不是直调用例</b>：四条通道级行为只有把「真过滤器 + 真 advice + 真控制器」
 * 挂到 MockMvc 上才测得到——{@code 401} 由 {@link InternalTokenFilter} 在进入 Controller 前产生，
 * {@code 404 + 3006} / {@code 400 + 1001} 由 {@link GlobalExceptionHandler} 翻译。</p>
 *
 * <p><b>不连数据库</b>：{@link FakeSupplierBindingMapper}（内存表，与真实表同语义）承担正常路径；
 * 「多条 ACTIVE 时<u>不依赖数据库返回顺序</u>」这条用 Mockito 让 Mapper 故意返回<b>逆序</b>行来验。
 * 真表断言另见 {@code application/supplier/SupplierAccountMysqlTest}（{@code PROD_IT_MYSQL=true} 才跑）。</p>
 *
 * <p><b>覆盖</b>：命中（{@code ACTIVE} → {@code accountId} + {@code status}）、未绑定（{@code 404 + 3006}）、
 * {@code DISABLED}（{@code 200 + status=DISABLED}，契约口径；不是 404）、缺/错 {@code X-Internal-Token}
 * （{@code 401 + 2001} 且不触达查询）、多条 {@code ACTIVE} 取 {@code account_id} 最小 + WARN 留痕、
 * 多条 {@code DISABLED} 同样取最小号、{@code supplierId} 为空/格式非法（{@code 400 + 1001}）、全程只读。</p>
 */
class InternalSupplierAccountControllerTest {

    /** 测试用内部 Token（真实值由部署方注入 {@code PROD_INTERNAL_TOKEN}，仓库不落真实值）。 */
    private static final String TOKEN = "test-internal-token";

    private static final String HEADER = InternalTokenFilter.HEADER_NAME;

    private static final ObjectMapper JSON = new ObjectMapper();

    private ListAppender<ILoggingEvent> logs;

    private Logger queryLogger;

    @BeforeEach
    void setUp() {
        queryLogger = (Logger) LoggerFactory.getLogger(SupplierAccountQuery.class);
        logs = new ListAppender<>();
        logs.start();
        queryLogger.addAppender(logs);
    }

    @AfterEach
    void tearDown() {
        queryLogger.detachAppender(logs);
    }

    @Test
    @DisplayName("7.1 命中：ACTIVE 绑定 → 200 + data.accountId/data.status，且不写绑定表")
    void activeBindingReturnsAccountId() throws Exception {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100001L, "s_0001", "ACTIVE");

        MvcResult result = mvcFor(mapper).perform(accountRequest("s_0001", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        JsonNode data = body.path("data");
        assertThat(data.path("accountId").asText())
                .as("account_id 是 bigint，出口按契约 string 类型给十进制串")
                .isEqualTo("100001");
        assertThat(data.path("status").asText()).isEqualTo("ACTIVE");
        assertThat(data.path("supplierId").isMissingNode())
                .as("契约只要求 accountId / status 两个字段，不自造包装、不回显 supplierId")
                .isTrue();
        assertThat(mapper.insertCalls()).as("本接口只读，不得新建/改写绑定行").isZero();
        assertThat(mapper.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("7.1 未绑定：查无绑定行 → 404 + 3006，data 为 null（不以空 200 表达）")
    void unboundSupplierReturns404With3006() throws Exception {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100001L, "s_0001", "ACTIVE");

        MvcResult result = mvcFor(mapper).perform(accountRequest("s_9999", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(404);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(3006);
        assertThat(body.path("data").isNull()).isTrue();
    }

    @Test
    @DisplayName("7.1 DISABLED：200 + status=DISABLED（契约口径，不是 404），accountId 为该解绑行账户号")
    void disabledBindingReturnsStatusDisabled() throws Exception {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100004L, "s_0003", "DISABLED");

        MvcResult result = mvcFor(mapper).perform(accountRequest("s_0003", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus())
                .as("解绑留痕必须可见：er.md §7.7「解绑置状态、不删行」，统一 404 会抹掉痕迹")
                .isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        assertThat(body.path("data").path("status").asText()).isEqualTo("DISABLED");
        assertThat(body.path("data").path("accountId").asText()).isEqualTo("100004");
        assertThat(body.path("data").path("status").asText()).isNotEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("7.1 缺 Token → 401 + 2001，且请求不进入查询（触达不到绑定表）")
    void missingTokenIsUnauthorizedAndDoesNotQuery() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);

        MvcResult result = mvcFor(mapper).perform(accountRequest("s_0001", null)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(401);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(2001);
        verifyNoInteractions(mapper);
    }

    @Test
    @DisplayName("7.1 错 Token / 未配置 Token → 401 + 2001（fail-closed，均不触达查询）")
    void wrongOrUnsetTokenIsUnauthorized() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        MockMvc mvc = mvcFor(mapper);

        assertThat(mvc.perform(accountRequest("s_0001", "another-token")).andReturn()
                .getResponse().getStatus()).isEqualTo(401);

        MockMvc unsetToken = MockMvcBuilders.standaloneSetup(controllerFor(mapper))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new InternalTokenFilter(""))
                .build();
        assertThat(unsetToken.perform(accountRequest("s_0001", TOKEN)).andReturn()
                .getResponse().getStatus())
                .as("未配置 = fail-closed，一律 401").isEqualTo(401);
        verifyNoInteractions(mapper);
    }

    @Test
    @DisplayName("7.1 多条 ACTIVE：取 account_id 最小者，并打 WARN（含 supplierId 与全部候选 accountId）")
    void multipleActiveBindingsKeepSmallestAccountAndWarn() throws Exception {
        // 故意让 Mapper 逆序返回（模拟「无 ORDER BY 时行序由执行计划决定」），用例仍须取最小号。
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0001")).thenReturn(List.of(
                row(100003L, "s_0001", "ACTIVE"),
                row(100001L, "s_0001", "ACTIVE"),
                row(100002L, "s_0001", "ACTIVE")));

        MvcResult result = mvcFor(mapper).perform(accountRequest("s_0001", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode data = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("data");
        assertThat(data.path("accountId").asText())
                .as("Ruling C：账户号递增分配，最小号 = 最早绑定 = 历史主运营方；不得依赖返回顺序")
                .isEqualTo("100001");
        assertThat(data.path("status").asText()).isEqualTo("ACTIVE");

        List<ILoggingEvent> warns = logs.list.stream()
                .filter(event -> event.getLevel() == Level.WARN)
                .toList();
        assertThat(warns).as("多条 ACTIVE 是脏数据，必须留痕").hasSize(1);
        String message = warns.get(0).getFormattedMessage();
        assertThat(message)
                .as("WARN 必须带 supplierId 与全部候选 accountId，便于运维定位脏绑定")
                .contains("s_0001", "100001", "100002", "100003");
    }

    @Test
    @DisplayName("7.1 入参：supplierId 格式非法 → 400 + 1001；空值同样 1001（防御性拦截，不查表）")
    void malformedSupplierIdIsRejected() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);

        MvcResult result = mvcFor(mapper).perform(accountRequest("supplier_1", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(1001);
        verifyNoInteractions(mapper);

        SupplierAccountQuery query = new SupplierAccountQuery(
                FakeSupplierBindingMapper.sessionFactoryFor(new FakeSupplierBindingMapper()));
        assertThatThrownBy(() -> query.load("   "))
                .as("空 supplierId 在查询前挡掉（400 + 1001）")
                .isInstanceOf(ReadFailureException.class)
                .hasMessageContaining("supplierId 为空");
        assertThatThrownBy(() -> query.load("s_" + "x".repeat(30)))
                .as("超过 varchar(32) 宽度同样按非法入参拦截")
                .isInstanceOf(ReadFailureException.class)
                .hasMessageContaining("格式非法");
    }

    @Test
    @DisplayName("7.1 多条 DISABLED：同样按 account_id 最小取值，保证解绑分支的返回值确定")
    void multipleDisabledBindingsAlsoKeepSmallestAccount() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0003")).thenReturn(List.of(
                row(100006L, "s_0003", "DISABLED"),
                row(100004L, "s_0003", "DISABLED")));

        MvcResult result = mvcFor(mapper).perform(accountRequest("s_0003", TOKEN)).andReturn();

        JsonNode data = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("data");
        assertThat(data.path("accountId").asText()).isEqualTo("100004");
        assertThat(data.path("status").asText()).isEqualTo("DISABLED");
        assertThat(logs.list.stream().filter(event -> event.getLevel() == Level.WARN))
                .as("多条 DISABLED 不产生「静默切换」风险，不刷 WARN").isEmpty();
    }

    @Test
    @DisplayName("7.1 只读：命中路径只走一条 selectAllBySupplierId，不调 insert（不改绑定表）")
    void readPathNeverWritesBindings() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0001")).thenReturn(List.of(row(100001L, "s_0001", "ACTIVE")));

        assertThat(mvcFor(mapper).perform(accountRequest("s_0001", TOKEN)).andReturn()
                .getResponse().getStatus()).isEqualTo(200);

        verify(mapper, times(1)).selectAllBySupplierId("s_0001");
        verify(mapper, never()).insert(any());
    }

    private MockMvc mvcFor(SupplierBindingMapper mapper) {
        return MockMvcBuilders.standaloneSetup(controllerFor(mapper))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new InternalTokenFilter(TOKEN))
                .build();
    }

    private static InternalSupplierAccountController controllerFor(SupplierBindingMapper mapper) {
        SqlSessionFactory sessionFactory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(SupplierBindingMapper.class)).thenReturn(mapper);
        return new InternalSupplierAccountController(new SupplierAccountQuery(sessionFactory));
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder accountRequest(
            String supplierId, String token) {
        var request = get("/prod/internal/suppliers/" + supplierId + "/account");
        if (token != null) {
            request.header(HEADER, token);
        }
        return request;
    }

    private static SupplierBindingEntity row(long accountId, String supplierId, String status) {
        SupplierBindingEntity entity = new SupplierBindingEntity();
        entity.setAccountId(accountId);
        entity.setSupplierId(supplierId);
        entity.setStatus(status);
        return entity;
    }
}