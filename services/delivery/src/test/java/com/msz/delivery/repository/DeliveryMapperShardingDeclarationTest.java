package com.msz.delivery.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.sharding.ShardingKey;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.2 的分表声明验收（<b>不需要真库</b>）：四个 Mapper 的每个方法都保留
 * {@code @ShardingKey} 声明（分片键 {@code orderId}、「订单月」路由字段 {@code createdAt}），
 * 但 SQL 写的是<b>单表</b>物理表名（不含 {@code _YYYYMM} 后缀）——注解只是预留，本期不启用按月路由
 * （design D5 / er.md §5.2、§5.3）。
 *
 * <p>口径说明：{@code _common} 的 {@link ShardingKey} 没有 {@code orderCreatedAtField} 属性（该库已冻结），
 * 因此 er.md 的 {@code orderCreatedAt} 落为 {@code createdAtField = "createdAt"}；启用分表时，
 * event / track / anchor 必须传「订单 {@code created_at}」而不是行内 {@code created_at}。</p>
 */
class DeliveryMapperShardingDeclarationTest {

    /** 四张表本期都是单表：SQL 里不得出现 {@code _YYYYMM} 形态的物理月表名。 */
    private static final java.util.regex.Pattern MONTHLY_TABLE =
            java.util.regex.Pattern.compile("_[0-9]{6}\\b");

    private static final List<Class<?>> MAPPERS = List.of(
            DeliveryOrderMapper.class,
            DeliveryOrderEventMapper.class,
            DeliveryTrackMapper.class,
            DeliveryTrackAnchorMapper.class);

    @Test
    @DisplayName("3.2 四个 Mapper 的每个方法都声明 @ShardingKey(orderId + createdAt)，且都带 @Insert/@Select/@Update")
    void everyMapperMethodDeclaresShardingKey() {
        for (Class<?> mapper : MAPPERS) {
            Method[] methods = mapper.getDeclaredMethods();
            assertThat(methods).as("%s 必须至少有一个方法", mapper.getSimpleName()).isNotEmpty();
            for (Method method : methods) {
                ShardingKey key = method.getAnnotation(ShardingKey.class);
                assertThat(key).as("%s#%s 必须保留 @ShardingKey 声明", mapper.getSimpleName(), method.getName())
                        .isNotNull();
                assertThat(key.businessKeyField())
                        .as("%s#%s 的分片键字段必须是 orderId（er.md §5.2 的 order_id）",
                                mapper.getSimpleName(), method.getName())
                        .isEqualTo("orderId");
                assertThat(key.createdAtField())
                        .as("%s#%s 的路由字段必须是 createdAt（orderCreatedAt 口径）",
                                mapper.getSimpleName(), method.getName())
                        .isEqualTo("createdAt");
                assertThat(method.isAnnotationPresent(Insert.class) || method.isAnnotationPresent(Select.class)
                        || method.isAnnotationPresent(Update.class))
                        .as("%s#%s 必须是有 SQL 的注解式方法", mapper.getSimpleName(), method.getName())
                        .isTrue();
            }
        }
    }

    @Test
    @DisplayName("3.2 本期不启用按月路由：Mapper SQL 只写单表名，不出现 _YYYYMM 月表")
    void mapperSqlTargetsSingleTablesNotMonthlyTables() {
        for (Class<?> mapper : MAPPERS) {
            for (Method method : mapper.getDeclaredMethods()) {
                String sql = sqlOf(method);
                assertThat(sql).as("%s#%s 的 SQL 不能为空", mapper.getSimpleName(), method.getName())
                        .isNotBlank();
                assertThat(MONTHLY_TABLE.matcher(sql).find())
                        .as("%s#%s 的 SQL 不得引用 _YYYYMM 月表（design D5：本期单表）",
                                mapper.getSimpleName(), method.getName())
                        .isFalse();
            }
        }
    }

    @Test
    @DisplayName("3.2 四张表名与 er.md 一致（本期单表）：delivery_order / delivery_order_event / "
            + "delivery_track / delivery_track_anchor")
    void mapperSqlUsesCanonicalSingleTableNames() {
        assertThat(allSql(DeliveryOrderMapper.class)).contains("delivery_order");
        assertThat(allSql(DeliveryOrderEventMapper.class)).contains("delivery_order_event");
        assertThat(allSql(DeliveryTrackMapper.class)).contains("delivery_track");
        assertThat(allSql(DeliveryTrackAnchorMapper.class)).contains("delivery_track_anchor");
    }

    private static String sqlOf(Method method) {
        Insert insert = method.getAnnotation(Insert.class);
        if (insert != null) {
            return String.join(" ", insert.value());
        }
        Update update = method.getAnnotation(Update.class);
        if (update != null) {
            return String.join(" ", update.value());
        }
        Select select = method.getAnnotation(Select.class);
        return select == null ? "" : String.join(" ", select.value());
    }

    private static String allSql(Class<?> mapper) {
        return Arrays.stream(mapper.getDeclaredMethods())
                .map(DeliveryMapperShardingDeclarationTest::sqlOf)
                .reduce("", (left, right) -> left + "\n" + right);
    }
}