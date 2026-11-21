package com.msz.common.sharding;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * CIVIC 四张月表在同一份公共实现上的路由回归 · 对应 tasks 1.3。
 *
 * <p>四张表（{@code forum_post} / {@code forum_reply} / {@code shop_review} / {@code merchant_post}）
 * 的业务时间字段都是 {@code created_at}，落表名形如 {@code <表名>_YYYYMM}，月份取该字段的 UTC 月份
 * （依据 services/civic/docs/er.md:218-222 与 :230）。用例里的时间刻意取 UTC 月末最后一刻，
 * 使「按 UTC 而非按东八区自然月」这一点可被断言：{@code 2026-01-31T23:30:00Z} 在东八区已是 2 月。</p>
 */
class CivicMonthlyTableRoutingTest {

    @Test
    @DisplayName("1.3: forum_post 按月路由到 forum_post_YYYYMM")
    void ut_forum_post_routes_to_month_table() {
        MonthlyShardingInterceptor interceptor = forTable("forum_post");

        String rewritten = interceptor.rewrite(
                "INSERT INTO forum_post (post_id, circle, created_at, status) VALUES (?, ?, ?, ?)",
                createdAt(Instant.parse("2026-01-31T23:30:00Z")));

        assertThat(rewritten).isEqualTo(
                "INSERT INTO forum_post_202601 (post_id, circle, created_at, status) VALUES (?, ?, ?, ?)");
    }

    @Test
    @DisplayName("1.3: forum_reply 按月路由到 forum_reply_YYYYMM")
    void ut_forum_reply_routes_to_month_table() {
        MonthlyShardingInterceptor interceptor = forTable("forum_reply");

        String rewritten = interceptor.rewrite(
                "INSERT INTO forum_reply (reply_id, post_id, created_at) VALUES (?, ?, ?)",
                createdAt(Instant.parse("2026-02-01T00:00:00Z")));

        assertThat(rewritten).isEqualTo(
                "INSERT INTO forum_reply_202602 (reply_id, post_id, created_at) VALUES (?, ?, ?)");
    }

    @Test
    @DisplayName("1.3: shop_review 按月路由到 shop_review_YYYYMM（LocalDateTime 按 UTC 月份）")
    void ut_shop_review_routes_to_month_table() {
        MonthlyShardingInterceptor interceptor = forTable("shop_review");

        String rewritten = interceptor.rewrite(
                "INSERT INTO shop_review (review_id, merchant_id, created_at) VALUES (?, ?, ?)",
                createdAt(LocalDateTime.of(2026, 3, 31, 23, 59, 59)));

        assertThat(rewritten).isEqualTo(
                "INSERT INTO shop_review_202603 (review_id, merchant_id, created_at) VALUES (?, ?, ?)");
    }

    @Test
    @DisplayName("1.3: merchant_post 按月路由到 merchant_post_YYYYMM")
    void ut_merchant_post_routes_to_month_table() {
        MonthlyShardingInterceptor interceptor = forTable("merchant_post");

        String rewritten = interceptor.rewrite(
                "INSERT INTO merchant_post (post_id, merchant_id, created_at) VALUES (?, ?, ?)",
                createdAt(Instant.parse("2026-12-31T23:59:59.999Z")));

        assertThat(rewritten).isEqualTo(
                "INSERT INTO merchant_post_202612 (post_id, merchant_id, created_at) VALUES (?, ?, ?)");
    }

    /** 每张月表一个拦截器实例（一个实例只认一张裸表名），装配方式与 acc 的 DaoSupport 一致。 */
    private static MonthlyShardingInterceptor forTable(String tableName) {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, tableName);
        interceptor.setProperties(properties);
        return interceptor;
    }

    private static Map<String, Object> createdAt(Instant instant) {
        Map<String, Object> params = new HashMap<>();
        params.put("createdAt", instant);
        return params;
    }

    private static Map<String, Object> createdAt(LocalDateTime localDateTime) {
        Map<String, Object> params = new HashMap<>();
        params.put("createdAt", localDateTime);
        return params;
    }
}
