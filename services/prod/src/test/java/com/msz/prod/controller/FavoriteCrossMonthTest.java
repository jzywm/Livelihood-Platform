package com.msz.prod.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.favorite.FavoriteRules;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.dto.FavoriteCreateBody;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 8.2 验收：跨月重复收藏去重（test-plan {@code UT-B06}）。
 *
 * <p>口径（design D4）：按「当月 + 上月」两张热表<b>各一次单表查询</b>，命中即 {@code 3007}；
 * 抓取的 SQL 必须<b>不含 UNION</b>、每次只落一张 {@code favorite_YYYYMM}。</p>
 */
class FavoriteCrossMonthTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final String ITEM_BODY = """
            {"targetType":"ITEM","targetId":"item_9201"}
            """;

    private static final Pattern PHYSICAL_TABLE = Pattern.compile("\\b(favorite_\\d{6})\\b");

    private CommerceFixture fixture;

    private MapperSqlProbe probe;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        fixture = new CommerceFixture();
        fixture.items.add(9201L, "s_1", "农资", "上月已收藏商品", "128.00", "袋",
                "LISTED", "2026-10-01T00:00:00Z");
        probe = new MapperSqlProbe();
        mvc = fixture.mockMvc();
    }

    @Test
    @DisplayName("UT-B06 跨月重复：当月未命中、上月命中 → 3007；两次单表查询、SQL 无 UNION")
    void crossMonthDuplicateHitsOnlyTwoSingleTableQueries() {
        Instant now = Instant.parse("2026-11-15T10:00:00Z");
        fixture.favorites.seed(100001L, FavoriteRules.TARGET_ITEM, "item_9201", "上月已收藏商品",
                Instant.parse("2026-10-20T10:00:00Z"));

        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.favoriteFlow().create(100001L,
                        new FavoriteCreateBody("ITEM", "item_9201"), now),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(com.msz.common.api.ErrorCode.STATUS_NOT_ALLOWED);

        List<FakeFavoriteMapper.SelectCall> selects = fixture.favorites.selectCalls();
        assertThat(selects).as("当月 + 上月各一次单表查询").hasSize(2);
        assertThat(selects).extracting(FakeFavoriteMapper.SelectCall::month)
                .containsExactly("202611", "202610");

        String currentSql = routedSelect(selects.get(0));
        String previousSql = routedSelect(selects.get(1));
        assertSingleTable(currentSql, "202611");
        assertSingleTable(previousSql, "202610");
        assertThat(currentSql).isNotEqualTo(previousSql);
        assertThat(fixture.favorites.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("UT-B06 跨月重复（HTTP）：→ 422 + 3007，客户端不感知是哪张月表命中")
    void crossMonthDuplicateMapsTo422And3007() throws Exception {
        FavoriteRules.MonthWindow months = FavoriteRules.hotMonths(Instant.now());
        fixture.favorites.seed(100001L, FavoriteRules.TARGET_ITEM, "item_9201", "上月已收藏商品",
                months.previousMonthStart().plusSeconds(86_400L));

        String response = mvc.perform(post("/prod/favorites")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(ITEM_BODY)
                        .header("X-User-Id", "100001"))
                .andExpect(status().isUnprocessableEntity())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode body = JSON.readTree(response);

        assertThat(body.get("code").asInt())
                .isEqualTo(com.msz.common.api.ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(fixture.favorites.rowCount()).isEqualTo(1);

        for (FakeFavoriteMapper.SelectCall call : fixture.favorites.selectCalls()) {
            String sql = routedSelect(call);
            assertThat(sql.toUpperCase(Locale.ROOT))
                    .as("跨月去重不得下发 UNION").doesNotContain(" UNION ");
        }
    }

    // ── 工具 ────────────────────────────────────────────────────────────────

    private String routedSelect(FakeFavoriteMapper.SelectCall call) {
        Map<String, Object> params = new HashMap<>();
        params.put("accountId", call.accountId());
        params.put("targetType", call.targetType());
        params.put("targetId", call.targetId());
        params.put("createdAt", call.createdAt());
        return probe.routed(FavoriteMapper.class, "selectByAccountAndTarget", params);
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