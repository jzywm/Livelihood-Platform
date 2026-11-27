package com.msz.prod.application.favorite;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.pojo.bo.FavoritePage;
import com.msz.prod.support.CommerceFixture;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 我的收藏（{@link FavoriteListQuery}）的超深页边界：每张月表的取行数饱和到
 * {@link Integer#MAX_VALUE}，不因 {@code page * pageSize} 整数溢出而退化成负数（负数 LIMIT 在
 * MySQL 上是语法错误，会把「翻到很后面」变成 500）。
 *
 * <p>不连数据库：{@link FakeFavoriteMapper} 为空表，断言的是分页归一与 SQL 入参。</p>
 */
class FavoriteListOverflowTest {

    private static final long ACCOUNT = 100001L;

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");

    @Test
    @DisplayName("超深页（page=Integer.MAX_VALUE）：取行数饱和、返回空页且 total 仍为真实计数")
    void veryDeepPageSaturatesFetchLimit() {
        CommerceFixture fixture = new CommerceFixture();

        FavoritePage page = fixture.favoriteListQuery()
                .list(ACCOUNT, null, Integer.MAX_VALUE, 100, NOW);

        assertThat(page.items()).isEmpty();
        assertThat(page.total()).isZero();
        assertThat(page.page()).isEqualTo(Integer.MAX_VALUE);
        assertThat(page.pageSize()).isEqualTo(100);
        assertThat(fixture.favorites.selectCalls())
                .as("当月 + 上月各一次单表查询")
                .hasSize(2);
        assertThat(fixture.favorites.selectCalls())
                .allSatisfy(call -> assertThat(call.limit())
                        .as("page*pageSize 溢出时饱和为 Integer.MAX_VALUE")
                        .isEqualTo(Integer.MAX_VALUE));
    }
}