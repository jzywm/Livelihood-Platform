package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.favorite.FavoriteRules;
import com.msz.prod.pojo.bo.FavoriteCreated;
import com.msz.prod.pojo.dto.FavoriteCreateBody;
import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.support.CommerceFixture;
import com.msz.prod.support.FakeFavoriteMapper;
import com.msz.prod.support.MapperSqlProbe;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 8.1 验收：{@code POST /prod/favorites}（test-plan {@code UT-B01} / {@code UT-B02} /
 * {@code UT-B05} / {@code UT-B07} / {@code UT-B08}）。
 *
 * <p>覆盖：按 {@code createdAt} 的 <b>UTC 月份</b>写对应 {@code favorite_YYYYMM}（真实注解 SQL +
 * 生产月表拦截器）、已带月份后缀的表名不重复改写、同月重复收藏 3007、{@code ITEM} 对象不存在
 * 3006、{@code SUPPLIER} 不校验存在性且 {@code name} 为快照、{@code fav_} 前缀 + 全局唯一号源。</p>
 */
class FavoriteCreateTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String ITEM_BODY = """
            {"targetType":"ITEM","targetId":"item_9101"}
            """;

    private static final String SUPPLIER_BODY = """
            {"targetType":"SUPPLIER","targetId":"s_missing"}
            """;

    private CommerceFixture fixture;

    private MapperSqlProbe probe;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new CommerceFixture();
        for (long itemId = 9101L; itemId <= 9110L; itemId++) {
            fixture.items.add(itemId, "s_1", "农资", "商品-" + itemId, "128.00", "袋",
                    "LISTED", "2026-01-01T00:00:00Z");
        }
        probe = new MapperSqlProbe();
        mvc = fixture.mockMvc();
    }

    @Test
    @DisplayName("UT-B01 写入路由：createdAt 按 UTC 归月 → favorite_202601 / favorite_202602")
    void utB01RoutesByUtcMonth() {
        FavoriteCreated january = fixture.favoriteFlow().create(100001L,
                new FavoriteCreateBody("ITEM", "item_9101"),
                Instant.parse("2026-01-31T23:59:59.999Z"));
        FavoriteCreated february = fixture.favoriteFlow().create(100001L,
                new FavoriteCreateBody("ITEM", "item_9102"),
                Instant.parse("2026-02-01T00:00:00Z"));

        assertThat(january.favoriteId()).startsWith(FavoriteRules.PREFIX);
        assertThat(february.favoriteId()).startsWith(FavoriteRules.PREFIX);

        String januarySql = routedInsert(0);
        String februarySql = routedInsert(1);
        assertThat(januarySql).startsWith("INSERT INTO favorite_202601 ");
        assertThat(januarySql).doesNotContain("favorite_202602");
        assertThat(februarySql).startsWith("INSERT INTO favorite_202602 ");
        assertThat(februarySql).doesNotContain("favorite_202601");
    }

    @Test
    @DisplayName("UT-B02 已带月份后缀的表名（favorite_202601）再进拦截器不重复改写")
    void utB02AlreadySuffixedTableIsNotRewritten() {
        String sql = "SELECT favorite_id FROM favorite_202601 WHERE account_id = ?";
        Map<String, Object> params = new HashMap<>();
        params.put("accountId", 100001L);
        params.put("createdAt", Instant.parse("2026-02-10T00:00:00Z"));

        String routed = probe.route(sql, params);

        assertThat(routed).isEqualTo(sql);
        assertThat(routed).doesNotContain("favorite_202601_");
    }

    @Test
    @DisplayName("UT-B05 同月重复收藏 → 3007（HTTP 422），不新增行")
    void utB05SameMonthDuplicateIsRejected() throws Exception {
        JsonNode first = performCreate("100001", ITEM_BODY);
        assertThat(first.get("code").asInt()).isZero();
        String favoriteId = first.get("data").get("favoriteId").asText();
        assertThat(favoriteId).startsWith(FavoriteRules.PREFIX);
        assertThat(first.get("data").size()).as("FavoriteResult 只回 favoriteId").isEqualTo(1);

        fixture.favorites.resetCalls();
        JsonNode duplicate = performCreate("100001", ITEM_BODY);

        assertThat(duplicate.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(fixture.favorites.rowCount()).isEqualTo(1);
        assertThat(fixture.favorites.selectCalls()).hasSize(2);
        assertThat(fixture.favorites.selectCalls())
                .extracting(FakeFavoriteMapper.SelectCall::month)
                .containsExactlyInAnyOrder(currentMonth(), previousMonth());
    }

    @Test
    @DisplayName("UT-B07 ITEM 对象不存在 → 3006（HTTP 404）；SUPPLIER 不校验存在性且 name 为快照")
    void utB07ItemMissingIsRejectedButSupplierIsNotValidated() throws Exception {
        JsonNode missing = performCreate("100001", """
                {"targetType":"ITEM","targetId":"item_999999"}
                """);
        assertThat(missing.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.OBJECT_NOT_FOUND);
        assertThat(fixture.favorites.rowCount()).isZero();

        JsonNode supplier = performCreate("100001", SUPPLIER_BODY);
        assertThat(supplier.get("code").asInt()).isZero();
        FakeFavoriteMapper.InsertCall insert = fixture.favorites.inserts().get(0);
        assertThat(insert.targetType()).isEqualTo(FavoriteRules.TARGET_SUPPLIER);
        assertThat(insert.name())
                .as("无供应商名称权威源，快照取 targetId")
                .isEqualTo("s_missing");
        assertThat(fixture.favorites.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("UT-B08 favoriteId：fav_ 前缀 + 全局号源（bizTag=favorite）跨月不重复")
    void utB08FavoriteIdsArePrefixedAndUnique() {
        Set<String> ids = new HashSet<>();
        Instant[] months = {
                Instant.parse("2026-01-10T10:00:00Z"), Instant.parse("2026-02-10T10:00:00Z")};
        for (int index = 0; index < 8; index++) {
            FavoriteCreated created = fixture.favoriteFlow().create(100001L,
                    new FavoriteCreateBody("ITEM", "item_" + (9101 + index)),
                    months[index % months.length]);
            assertThat(created.favoriteId()).startsWith("fav_");
            ids.add(created.favoriteId());
        }

        assertThat(ids).as("跨月批量收藏的 favoriteId 全局唯一").hasSize(8);
        assertThat(fixture.idGenerator.tags()).containsOnly(FavoriteRules.BIZ_TAG);
        assertThat(fixture.favorites.rowCount()).isEqualTo(8);
    }

    // ── 工具 ────────────────────────────────────────────────────────────────

    private String routedInsert(int index) {
        FakeFavoriteMapper.InsertCall call = fixture.favorites.inserts().get(index);
        Map<String, Object> params = new HashMap<>();
        params.put("favoriteId", call.favoriteId());
        params.put("accountId", call.accountId());
        params.put("targetType", call.targetType());
        params.put("targetId", call.targetId());
        params.put("name", call.name());
        params.put("createdAt", call.createdAt());
        return probe.routed(FavoriteMapper.class, "insert", params);
    }

    private JsonNode performCreate(String accountId, String json) throws Exception {
        String response = mvc.perform(post("/prod/favorites")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json)
                        .header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private static String currentMonth() {
        return YearMonth.from(Instant.now().atZone(ZoneOffset.UTC))
                .format(DateTimeFormatter.ofPattern("yyyyMM"));
    }

    private static String previousMonth() {
        return YearMonth.from(Instant.now().atZone(ZoneOffset.UTC)).minusMonths(1)
                .format(DateTimeFormatter.ofPattern("yyyyMM"));
    }
}