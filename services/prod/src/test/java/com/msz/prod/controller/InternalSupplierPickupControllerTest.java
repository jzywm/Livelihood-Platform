package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.supplier.SupplierPickupQuery;
import com.msz.prod.infrastructure.web.InternalTokenFilter;
import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 任务 2.4 验收：供应商取货点内部读
 * {@code GET /prod/internal/suppliers/{supplierId}/pickup}（契约口径 C-21 / design D1）。
 *
 * <p><b>为什么走 MockMvc 而不是直调用例</b>：通道级行为只有把「真过滤器 + 真 advice + 真控制器」
 * 挂到 MockMvc 上才测得到——{@code 401} 由 {@link InternalTokenFilter} 在进入 Controller 前产生，
 * {@code 404 + 3006} / {@code 400 + 1001} 由 {@link GlobalExceptionHandler} 翻译。</p>
 *
 * <p><b>不连数据库</b>：{@link SupplierBindingMapper} 用 Mockito 替身（会话工厂的
 * {@code openSession()/getMapper()} 接在同一替身上，与生产路径同形）。真表断言另见
 * {@code repository/MigrationMysqlTest}（{@code PROD_IT_MYSQL=true} 才跑）。</p>
 *
 * <p><b>覆盖</b>（逐条对齐规格 {@code prod-service/spec.md} 的 Scenario）：</p>
 * <ol>
 *   <li>已登记取货点 → {@code 200}，{@code pickup.detail/lng/lat} 与登记值逐字一致（6 位小数不缩位）；</li>
 *   <li>未登记（三列全 {@code null}）→ {@code 200} + {@code pickup=null}（键必须存在），绑定仍有效；</li>
 *   <li>部分登记（缺任一列 / 详址空白）→ 同样 {@code 200 + pickup=null}（Ruling：部分登记按未登记处理）；</li>
 *   <li>{@code supplierId} 未绑定 → {@code 404 + 3006}，{@code data=null}（不用空对象表达）；</li>
 *   <li>缺/错 {@code X-Internal-Token} → {@code 401 + 2001}，且请求不触达绑定表、不返回任何取货点字段；</li>
 *   <li>{@code DISABLED} 按契约原样返回（不视为未绑定）；多条 {@code ACTIVE} 沿用账户内部读的
 *       {@code account_id} 最小裁决；全程只读。</li>
 * </ol>
 */
class InternalSupplierPickupControllerTest {

    /** 测试用内部 Token（真实值由部署方注入 {@code PROD_INTERNAL_TOKEN}，仓库不落真实值）。 */
    private static final String TOKEN = "test-internal-token";

    private static final String HEADER = InternalTokenFilter.HEADER_NAME;

    /** 读回 JSON 时保留 BigDecimal（否则小数会被解析成 double，看不出「6 位小数逐字一致」）。 */
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);

    @Test
    @DisplayName("2.4 已登记：200 + pickup.detail/lng/lat，经纬度与登记值逐字一致（不改精度、不缩位）")
    void registeredPickupReturnsExactCoordinates() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0001")).thenReturn(List.of(
                row(100001L, "s_0001", "ACTIVE", "石家庄市裕华区 XX 商铺 3 号门",
                        "114.511000", "38.042000")));

        MvcResult result = mvcFor(mapper).perform(pickupRequest("s_0001", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        String rawBody = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(rawBody)
                .as("报文里的 6 位小数必须是 114.511000，不是 114.511（逐字一致）")
                .contains("\"lng\":114.511000", "\"lat\":38.042000");
        JsonNode body = JSON.readTree(rawBody);
        assertThat(body.path("code").asInt()).isZero();
        JsonNode data = body.path("data");
        assertThat(data.path("supplierId").asText()).isEqualTo("s_0001");
        assertThat(data.path("status").asText()).isEqualTo("ACTIVE");

        JsonNode pickup = data.path("pickup");
        assertThat(pickup.isObject()).as("三列齐备 → pickup 必须是对象而不是 null").isTrue();
        assertThat(pickup.path("detail").asText()).isEqualTo("石家庄市裕华区 XX 商铺 3 号门");
        assertThat(pickup.path("lng").decimalValue())
                .as("decimal(10,6) 原值：不得四舍五入/丢精度")
                .isEqualByComparingTo(new BigDecimal("114.511000"));
        assertThat(pickup.path("lat").decimalValue())
                .isEqualByComparingTo(new BigDecimal("38.042000"));
        // 精度断言看报文原文（rawBody 上面已断言 114.511000 / 38.042000）：Jackson 的 readTree
        // 默认会剥掉 BigDecimal 尾部零（JsonNodeFeature.STRIP_TRAILING_BIGDECIMAL_ZEROES），
        // 所以这里不再用 asText() 判「6 位小数」，避免把解析器的行为当成契约行为。
        assertThat(fieldNames(pickup)).as("契约 pickup.required=[detail,lng,lat]，不多不少")
                .containsExactlyInAnyOrder("detail", "lng", "lat");
        assertThat(fieldNames(data)).as("data 只含 supplierId/status/pickup，不自造包装")
                .containsExactlyInAnyOrder("supplierId", "status", "pickup");
    }

    @Test
    @DisplayName("2.4 未登记：三列全 NULL → 200 + pickup=null（键存在），绑定本身仍有效")
    void unregisteredPickupReturnsNullPickup() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0002")).thenReturn(List.of(
                row(100003L, "s_0002", "ACTIVE", null, null, null)));

        MvcResult result = mvcFor(mapper).perform(pickupRequest("s_0002", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).as("未登记坐标不是错误，绑定仍然有效").isEqualTo(200);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isZero();
        JsonNode data = body.path("data");
        assertThat(data.path("status").asText()).isEqualTo("ACTIVE");
        assertThat(data.has("pickup"))
                .as("pickup 是显式可空字段：键必须输出，调用方据 null 判「无取货点」")
                .isTrue();
        assertThat(data.path("pickup").isNull()).isTrue();
        assertThat(data.path("pickup").path("lng").isMissingNode())
                .as("不得用 0 或空对象占位（造假坐标比缺坐标更糟）").isTrue();
    }

    @Test
    @DisplayName("2.4 部分登记：缺任一列或详址空白 → 一律按未登记处理，pickup=null")
    void partiallyRegisteredPickupIsTreatedAsUnregistered() throws Exception {
        List<SupplierBindingEntity> cases = new ArrayList<>();
        cases.add(row(100001L, "s_0001", "ACTIVE", "石家庄市裕华区 XX 商铺", null, "38.042000"));
        cases.add(row(100001L, "s_0001", "ACTIVE", "石家庄市裕华区 XX 商铺", "114.511000", null));
        cases.add(row(100001L, "s_0001", "ACTIVE", "   ", "114.511000", "38.042000"));

        for (SupplierBindingEntity binding : cases) {
            SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
            when(mapper.selectAllBySupplierId("s_0001")).thenReturn(List.of(binding));

            MvcResult result = mvcFor(mapper).perform(pickupRequest("s_0001", TOKEN)).andReturn();

            assertThat(result.getResponse().getStatus()).isEqualTo(200);
            JsonNode data = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                    .path("data");
            assertThat(data.path("pickup").isNull())
                    .as("Ruling：三列不全（含空白详址）按未登记处理，不拼半个取货点")
                    .isTrue();
        }
    }

    @Test
    @DisplayName("2.4 未绑定：supplier_binding 查无该 supplierId → 404 + 3006，data=null")
    void unboundSupplierReturns404With3006() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_9999")).thenReturn(List.of());

        MvcResult result = mvcFor(mapper).perform(pickupRequest("s_9999", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(404);
        JsonNode body = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(body.path("code").asInt()).isEqualTo(3006);
        assertThat(body.path("data").isNull())
                .as("未绑定 MUST NOT 用空对象表达").isTrue();
    }

    @Test
    @DisplayName("2.4 缺 Token → 401 + 2001，请求不进入查询、不返回任何取货点字段")
    void missingTokenIsUnauthorizedAndDoesNotQuery() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);

        MvcResult result = mvcFor(mapper).perform(pickupRequest("s_0001", null)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(401);
        String body = result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(JSON.readTree(body).path("code").asInt()).isEqualTo(2001);
        assertThat(body).as("401 响应 MUST NOT 带出取货点字段").doesNotContain("pickup", "114.511");
        verifyNoInteractions(mapper);
    }

    @Test
    @DisplayName("2.4 错 Token / 未配置 Token → 401 + 2001（fail-closed，均不触达查询）")
    void wrongOrUnsetTokenIsUnauthorized() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        MockMvc mvc = mvcFor(mapper);

        assertThat(mvc.perform(pickupRequest("s_0001", "another-token")).andReturn()
                .getResponse().getStatus()).isEqualTo(401);

        MockMvc unsetToken = MockMvcBuilders.standaloneSetup(controllerFor(mapper))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new InternalTokenFilter(""))
                .build();
        assertThat(unsetToken.perform(pickupRequest("s_0001", TOKEN)).andReturn()
                .getResponse().getStatus())
                .as("未配置 = fail-closed，一律 401").isEqualTo(401);
        verifyNoInteractions(mapper);
    }

    @Test
    @DisplayName("2.4 DISABLED 按契约原样返回（200 + status=DISABLED），不视为未绑定")
    void disabledBindingIsReturnedAsIs() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0003")).thenReturn(List.of(
                row(100004L, "s_0003", "DISABLED", "石家庄市裕华区 XX 商铺",
                        "114.511000", "38.042000")));

        MvcResult result = mvcFor(mapper).perform(pickupRequest("s_0003", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode data = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("data");
        assertThat(data.path("status").asText()).isEqualTo("DISABLED");
        assertThat(data.path("pickup").path("lng").decimalValue())
                .isEqualByComparingTo(new BigDecimal("114.511000"));
    }

    @Test
    @DisplayName("2.4 多条 ACTIVE：沿用账户内部读的 account_id 最小裁决（两个内部读状态不矛盾）")
    void multipleActiveKeepSmallestAccountForPickup() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        // 故意逆序返回，模拟「无 ORDER BY 时行序由执行计划决定」。
        when(mapper.selectAllBySupplierId("s_0001")).thenReturn(List.of(
                row(100002L, "s_0001", "ACTIVE", "交接方地址", "118.000000", "39.000000"),
                row(100001L, "s_0001", "ACTIVE", "主运营方地址", "114.511000", "38.042000")));

        MvcResult result = mvcFor(mapper).perform(pickupRequest("s_0001", TOKEN)).andReturn();

        JsonNode data = JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("data");
        assertThat(data.path("status").asText()).isEqualTo("ACTIVE");
        assertThat(data.path("pickup").path("detail").asText())
                .as("取 account_id 最小的那条（与 7.1 账户内部读同一裁决）")
                .isEqualTo("主运营方地址");
    }

    @Test
    @DisplayName("2.4 只读：只走一条 selectAllBySupplierId，不调 insert（不改绑定表）")
    void readPathNeverWritesBindings() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);
        when(mapper.selectAllBySupplierId("s_0001")).thenReturn(List.of(
                row(100001L, "s_0001", "ACTIVE", "石家庄市裕华区 XX 商铺",
                        "114.511000", "38.042000")));

        assertThat(mvcFor(mapper).perform(pickupRequest("s_0001", TOKEN)).andReturn()
                .getResponse().getStatus()).isEqualTo(200);

        verify(mapper, times(1)).selectAllBySupplierId("s_0001");
        verify(mapper, never()).insert(any());
    }

    @Test
    @DisplayName("2.4 入参：supplierId 格式非法 → 400 + 1001（防御性拦截，不查表）")
    void malformedSupplierIdIsRejected() throws Exception {
        SupplierBindingMapper mapper = mock(SupplierBindingMapper.class);

        MvcResult result = mvcFor(mapper).perform(pickupRequest("supplier_1", TOKEN)).andReturn();

        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        assertThat(JSON.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("code").asInt()).isEqualTo(1001);
        verifyNoInteractions(mapper);
    }

    private MockMvc mvcFor(SupplierBindingMapper mapper) {
        return MockMvcBuilders.standaloneSetup(controllerFor(mapper))
                .setControllerAdvice(new GlobalExceptionHandler())
                .addFilters(new InternalTokenFilter(TOKEN))
                .build();
    }

    private static InternalSupplierPickupController controllerFor(SupplierBindingMapper mapper) {
        SqlSessionFactory sessionFactory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(SupplierBindingMapper.class)).thenReturn(mapper);
        return new InternalSupplierPickupController(new SupplierPickupQuery(sessionFactory));
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder pickupRequest(
            String supplierId, String token) {
        var request = get("/prod/internal/suppliers/" + supplierId + "/pickup");
        if (token != null) {
            request.header(HEADER, token);
        }
        return request;
    }

    private static SupplierBindingEntity row(long accountId, String supplierId, String status,
                                             String detail, String lng, String lat) {
        SupplierBindingEntity entity = new SupplierBindingEntity();
        entity.setAccountId(accountId);
        entity.setSupplierId(supplierId);
        entity.setStatus(status);
        entity.setPickupDetail(detail);
        entity.setPickupLng(lng == null ? null : new BigDecimal(lng));
        entity.setPickupLat(lat == null ? null : new BigDecimal(lat));
        return entity;
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }
}