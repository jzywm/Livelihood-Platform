package com.msz.prod.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.prod.config.ShardingConfiguration;
import com.msz.prod.pojo.entity.FavoriteEntity;
import com.msz.prod.pojo.entity.InquiryEntity;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.pojo.entity.SeckillSkuEntity;
import com.msz.prod.pojo.entity.SkuEntity;
import com.msz.prod.pojo.entity.SupplierBindingEntity;
import java.io.IOException;
import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.2 验收：7 个 Mapper 的<b>结构与契约</b>断言（不连数据库）。
 *
 * <p>四类断言：</p>
 * <ol>
 *   <li><b>装配</b>：{@link ProdDaoSupport} 产出的 {@link SqlSessionFactory} 注册了 7 个 Mapper、
 *       驼峰映射、{@code LocalCacheScope.STATEMENT}，且<b>只挂了 1 个月表拦截器</b>（G-05 / design D4）；</li>
 *   <li><b>返回类型</b>：每个方法只返回 {@code pojo/entity}、{@code List<entity>} 或基础类型
 *       （不出现 {@code *View} / {@code *Body}，G-18）；</li>
 *   <li><b>SQL 边界</b>：每条注解 SQL 只引用自己那一张 {@code er.md} 表，不写 {@code SELECT *}、
 *       不跨表 {@code JOIN}、不写 {@code UNION}（月表跨月禁止 UNION，design D4）；</li>
 *   <li><b>Javadoc</b>：每个 Mapper 的类注释都注明对应的 {@code er.md} 章号（§6 数据字典 / §7 表设计说明书）
 *       与索引名（任务 3.2 的交付物之一）。</li>
 * </ol>
 */
class MapperContractTest {

    /** 7 个注解式 Mapper（{@code er.md} §6 一表一个）。 */
    private static final List<Class<?>> MAPPERS = List.of(
            ItemMapper.class, SkuMapper.class, FavoriteMapper.class, InquiryMapper.class,
            SeckillActivityMapper.class, SeckillSkuMapper.class, SupplierBindingMapper.class);

    /** Mapper → 它唯一可引用的 er.md 表名（favorite 为逻辑裸表名，物理名按月改写）。 */
    private static final Map<Class<?>, String> ER_TABLE = new LinkedHashMap<>();

    /** Mapper → 其 Javadoc 必须点名的索引（{@code er.md} §7）。 */
    private static final Map<Class<?>, List<String>> ER_INDEXES = new LinkedHashMap<>();

    private static final Set<Class<?>> ENTITY_TYPES = Set.of(
            ItemEntity.class, SkuEntity.class, FavoriteEntity.class, InquiryEntity.class,
            SeckillActivityEntity.class, SeckillSkuEntity.class, SupplierBindingEntity.class);

    static {
        ER_TABLE.put(ItemMapper.class, "item");
        ER_TABLE.put(SkuMapper.class, "sku");
        ER_TABLE.put(FavoriteMapper.class, "favorite");
        ER_TABLE.put(InquiryMapper.class, "inquiry");
        ER_TABLE.put(SeckillActivityMapper.class, "seckill_activity");
        ER_TABLE.put(SeckillSkuMapper.class, "seckill_sku");
        ER_TABLE.put(SupplierBindingMapper.class, "supplier_binding");

        ER_INDEXES.put(ItemMapper.class,
                List.of("idx_supplier_status", "idx_category_status", "idx_status_updated"));
        ER_INDEXES.put(SkuMapper.class,
                List.of("uk_item_spec", "idx_item_id"));
        ER_INDEXES.put(FavoriteMapper.class,
                List.of("idx_account_created", "uk_account_target"));
        ER_INDEXES.put(InquiryMapper.class,
                List.of("idx_account_created", "idx_supplier_status"));
        ER_INDEXES.put(SeckillActivityMapper.class,
                List.of("idx_status_start", "idx_item_created"));
        ER_INDEXES.put(SeckillSkuMapper.class,
                List.of("uk_activity_spec"));
        ER_INDEXES.put(SupplierBindingMapper.class,
                List.of("idx_supplier_id"));
    }

    @Test
    @DisplayName("工厂注册 7 个 Mapper、驼峰映射、STATEMENT 缓存，且只挂 1 个月表拦截器")
    void factoryRegistersSixMappersAndSingleMonthlyInterceptor() {
        DataSource dataSource = mock(DataSource.class);
        MonthlyShardingInterceptor interceptor = new ShardingConfiguration().monthlyShardingInterceptor();
        SqlSessionFactory factory = new ProdDaoSupport(interceptor).factory(dataSource);
        Configuration configuration = factory.getConfiguration();

        assertThat(configuration.getEnvironment().getId()).isEqualTo(ProdDaoSupport.ENVIRONMENT_ID);
        assertThat(configuration.isMapUnderscoreToCamelCase())
                .as("列名 supplier_id ↔ 属性 supplierId 依赖驼峰映射")
                .isTrue();
        assertThat(configuration.getLocalCacheScope())
                .as("关闭会话级一级缓存：写后立即读不吃旧快照")
                .isEqualTo(LocalCacheScope.STATEMENT);
        assertThat(configuration.getInterceptors())
                .as("只注册一个月表拦截器（多注册会误改其它表名）")
                .hasSize(1)
                .first()
                .isSameAs(interceptor);

        assertThat(MAPPERS).hasSize(7);
        for (Class<?> mapper : MAPPERS) {
            assertThat(configuration.hasMapper(mapper))
                    .as("factory 必须已注册 %s", mapper.getSimpleName())
                    .isTrue();
            assertThat(configuration.getMapper(mapper, mock(SqlSession.class)))
                    .as("%s 的 Mapper 代理必须可构建（注解 SQL 绑定无误）", mapper.getSimpleName())
                    .isNotNull();
            assertThat(configuration.getMappedStatementNames())
                    .as("%s 至少解析出 1 条 MappedStatement", mapper.getSimpleName())
                    .anyMatch(name -> name.startsWith(mapper.getName() + "."));
        }
    }

    @Test
    @DisplayName("每个 Mapper 方法只返回 pojo/entity、List<entity> 或基础类型（G-18）")
    void mapperMethodsReturnEntityOrBasicTypes() {
        for (Class<?> mapper : MAPPERS) {
            Method[] methods = mapper.getDeclaredMethods();
            assertThat(methods).as("%s 必须声明至少 1 个方法", mapper.getSimpleName()).isNotEmpty();
            for (Method method : methods) {
                String label = mapper.getSimpleName() + "#" + method.getName();
                assertThat(hasSqlAnnotation(method)).as("%s 必须带注解 SQL", label).isTrue();

                Class<?> raw = method.getReturnType();
                if (raw == List.class) {
                    Type generic = method.getGenericReturnType();
                    assertThat(generic).as("%s 必须声明 List 的元素类型", label)
                            .isInstanceOf(ParameterizedType.class);
                    Type element = ((ParameterizedType) generic).getActualTypeArguments()[0];
                    assertThat(element).as("%s 的 List 元素必须是实体", label)
                            .isInstanceOf(Class.class);
                    assertThat(ENTITY_TYPES).as("%s 返回 %s，不是 pojo/entity", label, element)
                            .contains((Class<?>) element);
                    continue;
                }
                assertThat(raw.getSimpleName()).as("%s 不得返回 *View / *Body", label)
                        .doesNotEndWith("View")
                        .doesNotEndWith("Body");
                if (isBasicType(raw)) {
                    continue;
                }
                assertThat(ENTITY_TYPES).as("%s 返回 %s，不是 pojo/entity", label, raw.getSimpleName())
                        .contains(raw);
            }
        }
    }

    @Test
    @DisplayName("每条注解 SQL 只引用自己那一张 er.md 表，且无 SELECT * / JOIN / UNION")
    void mapperSqlOnlyTouchesItsOwnErTable() {
        for (Class<?> mapper : MAPPERS) {
            String expectedTable = ER_TABLE.get(mapper);
            int sqlCount = 0;
            for (Method method : mapper.getDeclaredMethods()) {
                String sql = sqlOf(method);
                if (sql == null) {
                    continue;
                }
                sqlCount++;
                String label = mapper.getSimpleName() + "#" + method.getName();
                assertThat(tableOf(sql)).as("%s 的目标表必须是 %s", label, expectedTable)
                        .isEqualTo(expectedTable);
                String upper = sql.toUpperCase(Locale.ROOT);
                assertThat(upper).as("%s 不得写 SELECT *", label).doesNotContain("SELECT *");
                assertThat(upper).as("%s 不得跨表 JOIN（er.md §5.3 禁止跨分片 JOIN）", label)
                        .doesNotContain(" JOIN ");
                assertThat(upper).as("%s 不得写 UNION（月表跨月必须分开发 SQL，design D4）", label)
                        .doesNotContain(" UNION ");
            }
            assertThat(sqlCount).as("%s 至少 1 条注解 SQL", mapper.getSimpleName()).isPositive();
        }
    }

    @Test
    @DisplayName("每个 Mapper 的 Javadoc 注明 er.md 章号与索引名（任务 3.2 交付物）")
    void everyMapperJavadocCitesErDocAndIndexes() throws IOException {
        for (Class<?> mapper : MAPPERS) {
            Path source = Path.of("src/main/java/com/msz/prod/repository/" + mapper.getSimpleName() + ".java");
            assertThat(source).as("%s 的源码必须存在", mapper.getSimpleName()).exists();
            String text = Files.readString(source, StandardCharsets.UTF_8);
            assertThat(text).as("%s 的 Javadoc 必须注明 er.md 章号", mapper.getSimpleName())
                    .contains("er.md", "§6.", "§7.");
            assertThat(text).as("%s 的 Javadoc 必须点名其索引", mapper.getSimpleName())
                    .contains(ER_INDEXES.get(mapper).toArray(new String[0]));
        }
    }

    // ── 反射工具 ────────────────────────────────────────────────────────────

    private static boolean isBasicType(Class<?> type) {
        return type.isPrimitive()
                || type == String.class
                || type == Long.class
                || type == Integer.class
                || type == Boolean.class;
    }

    private static boolean hasSqlAnnotation(Method method) {
        return method.isAnnotationPresent(Select.class)
                || method.isAnnotationPresent(Insert.class)
                || method.isAnnotationPresent(Update.class)
                || method.isAnnotationPresent(Delete.class);
    }

    private static String sqlOf(Method method) {
        Select select = method.getAnnotation(Select.class);
        if (select != null) {
            return String.join(" ", select.value());
        }
        Insert insert = method.getAnnotation(Insert.class);
        if (insert != null) {
            return String.join(" ", insert.value());
        }
        Update update = method.getAnnotation(Update.class);
        if (update != null) {
            return String.join(" ", update.value());
        }
        Delete delete = method.getAnnotation(Delete.class);
        if (delete != null) {
            return String.join(" ", delete.value());
        }
        return null;
    }

    /** 解析注解 SQL 的目标表：INSERT 取 INTO 后、SELECT 取 FROM 后、UPDATE 取语句首。 */
    private static String tableOf(String sql) {
        Matcher insert = Pattern.compile("INSERT\\s+INTO\\s+([A-Za-z_][A-Za-z0-9_]*)",
                Pattern.CASE_INSENSITIVE).matcher(sql);
        if (insert.find()) {
            return insert.group(1);
        }
        Matcher select = Pattern.compile("FROM\\s+([A-Za-z_][A-Za-z0-9_]*)",
                Pattern.CASE_INSENSITIVE).matcher(sql);
        if (select.find()) {
            return select.group(1);
        }
        Matcher update = Pattern.compile("^\\s*UPDATE\\s+([A-Za-z_][A-Za-z0-9_]*)\\s+SET",
                Pattern.CASE_INSENSITIVE).matcher(sql);
        if (update.find()) {
            return update.group(1);
        }
        return null;
    }
}