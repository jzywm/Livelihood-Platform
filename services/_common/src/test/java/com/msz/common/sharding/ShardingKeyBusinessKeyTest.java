package com.msz.common.sharding;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 分片键注解的业务键表达能力 · 对应 tasks 2.1 / 2.2。
 *
 * <p>业务键（{@code circle} / {@code merchant_id} / {@code post_id}）只作声明与评审依据，
 * 不参与路由：路由结果仍只由业务时间字段的 UTC 月份决定，故「业务键不同、时间相同 → 落同一月表」
 * 是本类的核心断言（design.md 的 D3）。acc 的既有声明不写 {@code businessKeyField}，
 * 由第三条用例守住 {@code ""} 缺省值。</p>
 */
class ShardingKeyBusinessKeyTest {

    @Test
    @DisplayName("2.2: circle / merchant_id / post_id 三种业务键声明均可读")
    void ut_business_key_values_readable() {
        assertThat(businessKeyOf("insertForumPost")).isEqualTo("circle");
        assertThat(businessKeyOf("insertShopReview")).isEqualTo("merchant_id");
        assertThat(businessKeyOf("insertForumReply")).isEqualTo("post_id");
    }

    @Test
    @DisplayName("2.1: 未声明业务键时缺省为空串，accountIdField / createdAtField 缺省值不变")
    void ut_business_key_defaults_to_empty() {
        ShardingKey declared = annotationOf("insertWalletFlow");

        assertThat(declared.businessKeyField()).isEmpty();
        assertThat(declared.accountIdField()).isEqualTo("accountId");
        assertThat(declared.createdAtField()).isEqualTo("createdAt");
    }

    @Test
    @DisplayName("2.2: 业务键不同、时间相同 → 落同一月表")
    void ut_different_business_keys_same_month_table() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor();
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "forum_post");
        interceptor.setProperties(properties);

        String sql = "INSERT INTO forum_post (post_id, circle, created_at) VALUES (?, ?, ?)";
        Instant sameInstant = Instant.parse("2026-05-31T23:59:59Z");

        String forCircleA = interceptor.rewrite(sql, params("circle", 11L, "createdAt", sameInstant));
        String forCircleB = interceptor.rewrite(sql, params("circle", 99L, "createdAt", sameInstant));

        assertThat(forCircleA).isEqualTo(forCircleB);
        assertThat(forCircleA).isEqualTo("INSERT INTO forum_post_202605 (post_id, circle, created_at) VALUES (?, ?, ?)");
    }

    private static String businessKeyOf(String methodName) {
        return annotationOf(methodName).businessKeyField();
    }

    private static ShardingKey annotationOf(String methodName) {
        for (Method method : CivicShardMapper.class.getDeclaredMethods()) {
            if (!method.getName().equals(methodName)) {
                continue;
            }
            ShardingKey declared = method.getAnnotation(ShardingKey.class);
            assertThat(declared).as("Mapper 方法必须声明 @ShardingKey: " + methodName).isNotNull();
            return declared;
        }
        throw new AssertionError("CivicShardMapper 缺少方法: " + methodName);
    }

    private static Map<String, Object> params(String key, Object value, String secondKey, Object secondValue) {
        Map<String, Object> params = new HashMap<>();
        params.put(key, value);
        params.put(secondKey, secondValue);
        return params;
    }

    /** 与 CIVIC 四张月表的分片键声明一致（services/civic/docs/er.md:218-222）。 */
    interface CivicShardMapper {

        @ShardingKey(accountIdField = "accountId", businessKeyField = "circle", createdAtField = "createdAt")
        int insertForumPost(Object post);

        @ShardingKey(accountIdField = "accountId", businessKeyField = "merchant_id", createdAtField = "createdAt")
        int insertShopReview(Object review);

        @ShardingKey(accountIdField = "accountId", businessKeyField = "post_id", createdAtField = "createdAt")
        int insertForumReply(Object reply);

        @ShardingKey(accountIdField = "accountId", createdAtField = "createdAt")
        int insertWalletFlow(Object flow);
    }
}
