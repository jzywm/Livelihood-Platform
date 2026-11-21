package com.msz.common.sharding;

import org.apache.ibatis.executor.statement.StatementHandler;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Plugin;
import org.apache.ibatis.plugin.Signature;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.sql.Connection;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.Properties;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 按月分表路由拦截器（MyBatis Interceptor，拦截 StatementHandler.prepare）。
 *
 * <p>识别 SQL 中配置的裸表名（词边界），按业务时间字段（缺省 {@code createdAt}）的 UTC 月份
 * 替换为 {@code <前缀>YYYYMM}；已带月份后缀的表名（如 {@code wallet_flow_202601}）因 "_" 属单词字符
 * 而不会命中，故不重复替换；参数取不到或类型非法 → 抛 {@link IllegalStateException}
 * （1003 口径由上层处理）。</p>
 *
 * <p>配置入口是 {@link #setProperties(Properties)}（即 MyBatis 插件的 {@code <property>}）：
 * 键 {@value #PROPERTY_TABLE_NAME} / {@value #PROPERTY_TABLE_PREFIX} /
 * {@value #PROPERTY_CREATED_AT_FIELD}。缺省值 {@code wallet_flow} 与 {@code wallet_flow_}
 * 逐字等于改造前的源码常量，因此未显式配置的下游（如 acc 的 {@code DaoSupport}）行为不变
 * （design.md 的 D5「向后兼容靠缺省值 = 当前常量」）。</p>
 *
 * <p>一个实例只认一张裸表名：多张月表需各注册一个实例（MyBatis 插件链支持多个拦截器实例），
 * 这也是 CIVIC 四张月表（forum_post / forum_reply / shop_review / merchant_post）的装配方式。
 * 跨分片约束不在本类做 SQL 静态校验，见同包 {@code package-info.java} 的评审清单 SC-1。</p>
 *
 * <p>依赖选型：{@code org.mybatis:mybatis} 3.5.x。理由：本拦截器只依赖
 * {@link Interceptor}/{@link StatementHandler}/{@link BoundSql} 等标准 MyBatis SPI，
 * 不涉及 MyBatis-Plus 特有类，引入 mybatis-plus-core 会带入无谓的传递依赖（YAGNI）。</p>
 */
@Intercepts({
        @Signature(type = StatementHandler.class, method = "prepare", args = {Connection.class, Integer.class})
})
public final class MonthlyShardingInterceptor implements Interceptor {

    /** 配置键：SQL 中待改写的裸表名。 */
    public static final String PROPERTY_TABLE_NAME = "tableName";
    /** 配置键：改写后的月表前缀；未配置时取 {@code tableName + "_"}。 */
    public static final String PROPERTY_TABLE_PREFIX = "tablePrefix";
    /** 配置键：业务时间字段名（按月路由依据）。 */
    public static final String PROPERTY_CREATED_AT_FIELD = "createdAtField";

    /** 缺省裸表名，与改造前的源码常量逐字一致。 */
    static final String DEFAULT_TABLE_NAME = "wallet_flow";
    /** 缺省月表前缀，与改造前的源码常量逐字一致。 */
    static final String DEFAULT_TABLE_PREFIX = "wallet_flow_";
    static final String DEFAULT_CREATED_AT_FIELD = "createdAt";

    private static final DateTimeFormatter MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyyMM");
    private static final Field SQL_FIELD = sqlField();

    /** 以下字段只在 MyBatis 注册期由构造器 / {@link #setProperties(Properties)} 写入，运行期只读。 */
    private String tableName;
    private Pattern tableLookup;
    private String tablePrefix;
    private String createdAtField;

    public MonthlyShardingInterceptor() {
        this(DEFAULT_CREATED_AT_FIELD);
    }

    public MonthlyShardingInterceptor(String createdAtField) {
        configure(DEFAULT_TABLE_NAME, DEFAULT_TABLE_PREFIX, createdAtField);
    }

    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        StatementHandler handler = (StatementHandler) invocation.getTarget();
        BoundSql boundSql = handler.getBoundSql();
        String sql = boundSql.getSql();
        String rewritten = rewrite(sql, boundSql.getParameterObject());
        if (!rewritten.equals(sql)) {
            setSql(boundSql, rewritten);
        }
        return invocation.proceed();
    }

    @Override
    public Object plugin(Object target) {
        return Plugin.wrap(target, this);
    }

    /**
     * 接住 MyBatis 插件配置；未给出的键沿用当前值，故只配 {@code tableName} 即可完成新表接入，
     * 前缀按 {@code tableName + "_"} 推导（缺省情形仍得 {@code wallet_flow_}）。
     */
    @Override
    public void setProperties(Properties properties) {
        if (properties == null) {
            return;
        }
        String name = orFallback(properties.getProperty(PROPERTY_TABLE_NAME), tableName);
        String prefix = orFallback(properties.getProperty(PROPERTY_TABLE_PREFIX), name + "_");
        String field = orFallback(properties.getProperty(PROPERTY_CREATED_AT_FIELD), createdAtField);
        configure(name, prefix, field);
    }

    /** 包内可见，供单测直接断言改写结果。 */
    String rewrite(String sql, Object parameterObject) {
        if (sql == null || !tableLookup.matcher(sql).find()) {
            return sql;
        }
        Object createdAt = resolve(parameterObject, createdAtField);
        if (createdAt == null) {
            throw new IllegalStateException(
                    "按月分表缺少 " + createdAtField + " 参数，无法路由（1003 口径由上层处理）");
        }
        String table = tablePrefix + utcMonth(createdAt);
        return tableLookup.matcher(sql).replaceAll(Matcher.quoteReplacement(table));
    }

    private void configure(String name, String prefix, String field) {
        this.tableName = name;
        this.tableLookup = wordBoundary(name);
        this.tablePrefix = prefix;
        if (field != null && !field.isEmpty()) {
            this.createdAtField = field;
        }
    }

    private static Pattern wordBoundary(String tableName) {
        // quote：表名允许带被正则解释的字符（如 "civic.forum_post"），不转义会把配置值当语法。
        return Pattern.compile("\\b" + Pattern.quote(tableName) + "\\b");
    }

    private static String orFallback(String value, String fallback) {
        if (value == null) {
            return fallback;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? fallback : trimmed;
    }

    private static Object resolve(Object parameterObject, String field) {
        if (parameterObject == null) {
            return null;
        }
        if (parameterObject instanceof Map<?, ?> map) {
            return map.get(field);
        }
        // POJO：优先 getter，其次字段。
        String getter = "get" + Character.toUpperCase(field.charAt(0)) + field.substring(1);
        try {
            Method m = parameterObject.getClass().getMethod(getter);
            return m.invoke(parameterObject);
        } catch (ReflectiveOperationException ignored) {
            // 回退到字段读取
        }
        try {
            Field f = parameterObject.getClass().getDeclaredField(field);
            f.setAccessible(true);
            return f.get(parameterObject);
        } catch (ReflectiveOperationException e) {
            return null;
        }
    }

    private static String utcMonth(Object createdAt) {
        Instant instant;
        if (createdAt instanceof Instant i) {
            instant = i;
        } else if (createdAt instanceof LocalDateTime ldt) {
            instant = ldt.toInstant(ZoneOffset.UTC);
        } else {
            throw new IllegalStateException(
                    "createdAt 类型非法（需 Instant 或 LocalDateTime）: " + createdAt.getClass().getName());
        }
        YearMonth month = YearMonth.from(instant.atZone(ZoneOffset.UTC));
        return month.format(MONTH_FORMAT);
    }

    private static Field sqlField() {
        try {
            Field f = BoundSql.class.getDeclaredField("sql");
            f.setAccessible(true);
            return f;
        } catch (NoSuchFieldException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    private static void setSql(BoundSql boundSql, String sql) {
        try {
            SQL_FIELD.set(boundSql, sql);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("无法改写 BoundSql.sql", e);
        }
    }
}
