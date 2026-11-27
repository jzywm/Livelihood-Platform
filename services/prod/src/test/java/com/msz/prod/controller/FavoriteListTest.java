package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.favorite.FavoriteRules;
import com.msz.prod.pojo.bo.FavoritePage;
import com.msz.prod.pojo.bo.FavoriteSummary;
import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.support.CommerceFixture;
import com.msz.prod.support.FakeFavoriteMapper;
import com.msz.prod.support.MapperSqlProbe;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 8.3 验收：{@code GET /prod/favorites}（test-plan {@code UT-B09} / {@code UT-B10} /
 * {@code UT-B12} / {@code IT-09} / {@code SEC-05}）。
 *
 * <p>覆盖：跨月逐表单表查询 + 应用层归并分页与 {@code total}、排序
 * {@code (created_at DESC, favorite_id DESC)}、{@code account_id} 下推隔离（他人收藏零返回）、
 * 收藏后立即读、SQL 无 UNION / 每次只落一张月表。</p>
 */
class FavoriteListTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final Pattern PHYSICAL_TABLE = Pattern.compile("\\b(favorite_\\d{6})\\b");

    private static final Instant NOW = Instant.parse("2026-11-15T10:00:00Z");

    private CommerceFixture fixture;

    private MapperSqlProbe probe;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new CommerceFixture();
        fixture.favorites
                .seed(100001L, "ITEM", "item_1", "商品1", Instant.parse("2026-11-05T10:00:00Z"))
                .seed(100001L, "ITEM", "item_2", "商品2", Instant.parse("2026-11-20T10:00:00Z"))
                .seed(100001L, "ITEM", "item_3", "商品3", Instant.parse("2026-10-25T10:00:00Z"))
                .seed(100001L, "ITEM", "item_4", "商品4", Instant.parse("2026-10-01T10:00:00Z"))
                .seed(100001L, "SUPPLIER", "s_9", "供应商9", Instant.parse("2026-11-10T10:00:00Z"))
                .seed(100002L, "ITEM", "item_5", "他人商品5", Instant.parse("2026-11-06T10:00:00Z"))
                .seed(100002L, "ITEM", "item_6", "他人商品6", Instant.parse("2026-10-06T10:00:00Z"));
        probe = new MapperSqlProbe();
        mvc = fixture.mockMvc();
    }

    @Test
    @DisplayName("UT-B09 / IT-09 跨月归并：总数为两月之和、排序稳定、按页切分")
    void utB09It09MergesTwoMonthTablesInApplicationLayer() {
        FavoritePage first = fixture.favoriteListQuery().list(100001L, null, 1, 3, NOW);

        assertThat(first.total()).as("当月 3 行 + 上月 2 行").isEqualTo(5);
        assertThat(first.items()).extracting(FavoriteSummary::targetId)
                .containsExactly("item_2", "s_9", "item_1");

        FavoritePage second = fixture.favoriteListQuery().list(100001L, null, 2, 3, NOW);
        assertThat(second.items()).extracting(FavoriteSummary::targetId)
                .containsExactly("item_3", "item_4");

        FavoritePage filtered = fixture.favoriteListQuery().list(100001L, "ITEM", 1, 10, NOW);
        assertThat(filtered.total()).isEqualTo(4);
        assertThat(filtered.items()).extracting(FavoriteSummary::targetId)
                .containsExactly("item_2", "item_1", "item_3", "item_4");
    }

    @Test
    @DisplayName("UT-B09 跨月只发单表查询：每张月表各一次 SELECT / COUNT，SQL 无 UNION")
    void utB09CrossMonthQueriesAreSingleTable() {
        fixture.favorites.resetCalls();
        fixture.favoriteListQuery().list(100001L, null, 1, 3, NOW);

        List<FakeFavoriteMapper.SelectCall> selects = fixture.favorites.selectCalls();
        List<FakeFavoriteMapper.CountCall> counts = fixture.favorites.countCalls();
        assertThat(selects).hasSize(2);
        assertThat(counts).hasSize(2);
        assertThat(selects).extracting(FakeFavoriteMapper.SelectCall::month)
                .containsExactly("202611", "202610");
        assertThat(counts).extracting(FakeFavoriteMapper.CountCall::month)
                .containsExactly("202611", "202610");

        for (FakeFavoriteMapper.SelectCall call : selects) {
            assertSingleTable(probe.routed(FavoriteMapper.class, "selectByAccount",
                    selectParams(call)), call.month());
        }
        for (FakeFavoriteMapper.CountCall call : counts) {
            Map<String, Object> params = new HashMap<>();
            params.put("accountId", call.accountId());
            params.put("createdAt", call.createdAt());
            assertSingleTable(probe.routed(FavoriteMapper.class, "countByAccount", params),
                    call.month());
        }
    }

    @Test
    @DisplayName("UT-B10 / SEC-05 account_id 下推：他人收藏零返回，accountId 查询参数不参与")
    void utB10Sec05OtherAccountsAreInvisible() throws Exception {
        FavoritePage page = fixture.favoriteListQuery().list(100001L, null, 1, 20, NOW);
        assertThat(page.items()).extracting(FavoriteSummary::targetId)
                .doesNotContain("item_5", "item_6");
        assertThat(page.total()).isEqualTo(5);

        FavoriteRules.MonthWindow months = FavoriteRules.hotMonths(Instant.now());
        fixture.favorites
                .seed(100001L, "SUPPLIER", "s_own_now", "本人", months.currentMonthStart().plusSeconds(60))
                .seed(100002L, "SUPPLIER", "s_other_now", "他人", months.currentMonthStart().plusSeconds(120));
        JsonNode body = performGet("100001", "?accountId=100002&page=1&pageSize=50");

        String responseText = body.toString();
        assertThat(responseText).doesNotContain("s_other_now");
        assertThat(responseText).contains("s_own_now");
        assertThat(StreamSupport.stream(body.get("data").get("list").spliterator(), false)
                .map(node -> node.get("targetId").asText())
                .toList()).doesNotContain("s_other_now");
    }

    @Test
    @DisplayName("UT-B12 收藏后立即读：新建收藏马上出现在列表首位")
    void utB12ReadAfterWriteSeesNewFavorite() throws Exception {
        JsonNode created = JSON.readTree(mvc.perform(post("/prod/favorites")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetType\":\"SUPPLIER\",\"targetId\":\"s_live_1\"}")
                        .header("X-User-Id", "100001"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(created.get("code").asInt()).isZero();
        String favoriteId = created.get("data").get("favoriteId").asText();

        JsonNode list = performGet("100001", "?page=1&pageSize=20");
        JsonNode first = list.get("data").get("list").get(0);

        assertThat(first.get("favoriteId").asText()).isEqualTo(favoriteId);
        assertThat(first.get("targetId").asText()).isEqualTo("s_live_1");
    }

    // ── 工具 ────────────────────────────────────────────────────────────────

    private JsonNode performGet(String accountId, String query) throws Exception {
        String response = mvc.perform(get("/prod/favorites" + query)
                        .header("X-User-Id", accountId))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(response);
    }

    private static Map<String, Object> selectParams(FakeFavoriteMapper.SelectCall call) {
        Map<String, Object> params = new HashMap<>();
        params.put("accountId", call.accountId());
        params.put("createdAt", call.createdAt());
        params.put("limit", call.limit());
        params.put("offset", call.offset());
        return params;
    }

    private static void assertSingleTable(String sql, String expectedMonth) {
        String upper = sql.toUpperCase(Locale.ROOT);
        assertThat(upper).doesNotContain(" UNION ");
        assertThat(upper).doesNotContain(" JOIN ");
        Matcher matcher = PHYSICAL_TABLE.matcher(sql);
        assertThat(matcher.find()).as("必须路由到月表：%s", sql).isTrue();
        assertThat(matcher.group(1)).isEqualTo("favorite_" + expectedMonth);
        assertThat(matcher.find()).as("一条 SQL 只能引用一张月表：%s", sql).isFalse();
    }
}