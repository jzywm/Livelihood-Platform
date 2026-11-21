package com.msz.common.sharding;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 月表名（裸表名 / 前缀）可配置的用例 · 对应 tasks 1.1 / 1.2。
 *
 * <p>四条要求各自独立成用例：①缺省配置下改写结果与改造前逐字一致、②自定义前缀可改写、
 * ③已带月份后缀不重复改写、④缺失业务时间参数仍抛既有异常。改造前常量取值的对照基点是
 * {@link MonthlyShardingInterceptor#DEFAULT_TABLE_NAME} 与
 * {@link MonthlyShardingInterceptor#DEFAULT_TABLE_PREFIX}。</p>
 */
class MonthlyShardingTableConfigTest {

    private static final String WALLET_FLOW_INSERT =
            "INSERT INTO wallet_flow (id, account_id, amount, created_at) VALUES (?, ?, ?, ?)";

    @Test
    @DisplayName("1.2①: 缺省配置下 wallet_flow 改写结果与改造前逐字一致")
    void ut_default_config_rewrite_is_identical_to_before() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Map<String, Object> params = new HashMap<>();
        params.put("createdAt", Instant.parse("2026-01-31T23:59:59.999Z"));

        assertThat(interceptor.rewrite(WALLET_FLOW_INSERT, params))
                .isEqualTo("INSERT INTO wallet_flow_202601 (id, account_id, amount, created_at) VALUES (?, ?, ?, ?)");
    }

    @Test
    @DisplayName("1.1: 缺省值逐字等于改造前常量，空配置不改变缺省")
    void ut_defaults_equal_previous_constants() {
        assertThat(MonthlyShardingInterceptor.DEFAULT_TABLE_NAME).isEqualTo("wallet_flow");
        assertThat(MonthlyShardingInterceptor.DEFAULT_TABLE_PREFIX).isEqualTo("wallet_flow_");

        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        interceptor.setProperties(new Properties());

        assertThat(interceptor.rewrite("SELECT * FROM wallet_flow WHERE id = ?", createdAt("2026-07-01T00:00:00Z")))
                .isEqualTo("SELECT * FROM wallet_flow_202607 WHERE id = ?");
    }

    @Test
    @DisplayName("1.2②: 自定义 tableName + tablePrefix 可改写")
    void ut_custom_table_and_prefix_rewrite() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "forum_post");
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_PREFIX, "civic_forum_post_");
        interceptor.setProperties(properties);

        assertThat(interceptor.rewrite("INSERT INTO forum_post (post_id, circle) VALUES (?, ?)",
                createdAt("2026-02-01T00:00:00Z")))
                .isEqualTo("INSERT INTO civic_forum_post_202602 (post_id, circle) VALUES (?, ?)");
    }

    @Test
    @DisplayName("1.2②: 只配 tableName 时前缀按 tableName + 下划线推导")
    void ut_prefix_derived_from_table_name() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "shop_review");
        interceptor.setProperties(properties);

        assertThat(interceptor.rewrite("UPDATE shop_review SET status = ? WHERE review_id = ?",
                createdAt("2026-03-31T23:00:00Z")))
                .isEqualTo("UPDATE shop_review_202603 SET status = ? WHERE review_id = ?");
    }

    @Test
    @DisplayName("1.2③: 已带月份后缀的表名不重复改写（自定义表名同样适用）")
    void ut_already_suffixed_custom_table_not_rewritten() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "merchant_post");
        interceptor.setProperties(properties);

        String sql = "SELECT * FROM merchant_post_202601 WHERE merchant_id = ?";
        assertThat(interceptor.rewrite(sql, createdAt("2026-01-15T10:30:00Z"))).isEqualTo(sql);
    }

    @Test
    @DisplayName("1.2④: 缺失 createdAt 仍抛既有 IllegalStateException")
    void ut_missing_created_at_still_throws() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "forum_reply");
        interceptor.setProperties(properties);

        assertThatThrownBy(() -> interceptor.rewrite("INSERT INTO forum_reply (reply_id) VALUES (?)", Map.of()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("createdAt");
    }

    @Test
    @DisplayName("1.1: 未配置的表名不受影响（避免误配静默改写）")
    void ut_unconfigured_table_names_untouched() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        String sql = "SELECT * FROM forum_post WHERE circle = ?";

        assertThat(interceptor.rewrite(sql, createdAt("2026-01-15T10:30:00Z"))).isEqualTo(sql);
    }

    private static Map<String, Object> createdAt(String instant) {
        Map<String, Object> params = new HashMap<>();
        params.put("createdAt", Instant.parse(instant));
        return params;
    }
}
