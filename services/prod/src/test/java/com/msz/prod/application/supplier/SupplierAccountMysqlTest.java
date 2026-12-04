package com.msz.prod.application.supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.bo.SupplierAccountBinding;
import com.msz.prod.repository.ProdDaoSupport;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Properties;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 7.1 的真库验收：断言内部读接口读的是 <b>{@code supplier_binding} 真表</b>（不是内存替身）。
 *
 * <p><b>默认跳过</b>：与 {@code repository/MigrationMysqlTest} 同口径，设 {@code PROD_IT_MYSQL=true}
 * 才执行。缺省连接 {@code jdbc:mysql://127.0.0.1:3307/prod}（本机 MySQL 8.0.35，root 空口令），
 * 可用系统属性覆盖 {@code -Dprod.it.url=... -Dprod.it.user=... -Dprod.it.password=...}。</p>
 *
 * <p><b>为什么先跑 Flyway</b>：表结构与种子（{@code V1}/{@code V2}/{@code V3}）是部署物，
 * 本用例不手建表；迁移幂等（{@code ON DUPLICATE KEY UPDATE}），可重复执行。</p>
 *
 * <p><b>生产同形接线</b>：{@link SqlSessionFactory} 由 {@link ProdDaoSupport} 构建（驼峰映射、
 * {@code LocalCacheScope.STATEMENT}、月表拦截器、6 个 Mapper 显式注册）——即线上那条装配路径，
 * 不另拼一个精简工厂。测试数据只用 {@code s_it_71*} 前缀，用例后删干净，不碰 V3 种子行。</p>
 */
@EnabledIfEnvironmentVariable(named = "PROD_IT_MYSQL", matches = "true")
class SupplierAccountMysqlTest {

    /** 缺省连接串：本机真库（口径同 services/prod/.env.example 的 PROD_DB_URL，端口按任务给定 3307）。 */
    private static final String DEFAULT_URL =
            "jdbc:mysql://127.0.0.1:3307/prod?useUnicode=true&characterEncoding=utf8"
                    + "&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true";

    /** 测试用供应商号（{@code s_} 前缀，落在 varchar(32) 内；用后即删）。 */
    private static final String MULTI_ACTIVE = "s_it_7101";

    private static final String DISABLED_ONLY = "s_it_7102";

    private static final String NOT_BOUND = "s_it_7103";

    private static DataSource dataSource;

    private static SupplierAccountQuery query;

    @BeforeAll
    static void migrateAndWire() {
        dataSource = new DriverManagerDataSource(
                System.getProperty("prod.it.url", DEFAULT_URL),
                System.getProperty("prod.it.user", "root"),
                System.getProperty("prod.it.password", ""));
        Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .baselineVersion("0")
                .load()
                .migrate();
        query = new SupplierAccountQuery(factory());
    }

    @AfterEach
    void cleanTestRows() throws SQLException {
        execute("DELETE FROM supplier_binding WHERE supplier_id LIKE 's_it_71%'");
    }

    @Test
    @DisplayName("7.1 真表：JDBC 直插两条 ACTIVE（逆序 account_id）→ 读出最小号 710011 + ACTIVE")
    void readsSmallestActiveFromRealTable() throws SQLException {
        // 故意先插大号再插小号：证明取值不依赖「插入顺序 / 数据库返回顺序」。
        execute("INSERT INTO supplier_binding (account_id, supplier_id, status) "
                + "VALUES (710012, '" + MULTI_ACTIVE + "', 'ACTIVE')");
        execute("INSERT INTO supplier_binding (account_id, supplier_id, status) "
                + "VALUES (710011, '" + MULTI_ACTIVE + "', 'ACTIVE')");

        SupplierAccountBinding binding = query.load(MULTI_ACTIVE);

        assertThat(binding.accountId())
                .as("Ruling C：多条 ACTIVE 取 account_id 最小者（历史主运营方）")
                .isEqualTo(710011L);
        assertThat(binding.status()).isEqualTo("ACTIVE");
        assertThat(countOf("SELECT COUNT(*) FROM supplier_binding WHERE supplier_id = '" + MULTI_ACTIVE + "'"))
                .as("读取是只读动作：真表行数不变、不自动建绑定")
                .isEqualTo(2L);
    }

    @Test
    @DisplayName("7.1 真表：只有 DISABLED 行 → 200 分支的 status=DISABLED + 该行账户号（不是 404）")
    void disabledOnlyReturnsStatusDisabled() throws SQLException {
        execute("INSERT INTO supplier_binding (account_id, supplier_id, status) "
                + "VALUES (710021, '" + DISABLED_ONLY + "', 'DISABLED')");

        SupplierAccountBinding binding = query.load(DISABLED_ONLY);

        assertThat(binding.accountId()).isEqualTo(710021L);
        assertThat(binding.status()).isEqualTo("DISABLED");
    }

    @Test
    @DisplayName("7.1 真表：解绑后（UPDATE 置 DISABLED）立即读到 DISABLED——不吃一级缓存旧快照")
    void disableIsVisibleImmediately() throws SQLException {
        execute("INSERT INTO supplier_binding (account_id, supplier_id, status) "
                + "VALUES (710031, 's_it_7104', 'ACTIVE')");
        assertThat(query.load("s_it_7104").status()).isEqualTo("ACTIVE");

        execute("UPDATE supplier_binding SET status = 'DISABLED' WHERE account_id = 710031");

        assertThat(query.load("s_it_7104").status())
                .as("LocalCacheScope.STATEMENT：解绑后立刻可读到，不读旧快照")
                .isEqualTo("DISABLED");
    }

    @Test
    @DisplayName("7.1 真表：查无绑定行 → 404 + 3006（不以空 200 或 DISABLED 冒充）")
    void unknownSupplierIsNotFound() {
        assertThatThrownBy(() -> query.load(NOT_BOUND))
                .isInstanceOf(ReadFailureException.class)
                .satisfies(error -> assertThat(((ReadFailureException) error).code()).isEqualTo(3006));
    }

    private static SqlSessionFactory factory() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor("createdAt");
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "favorite");
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_PREFIX, "favorite_");
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_CREATED_AT_FIELD, "createdAt");
        interceptor.setProperties(properties);
        return new ProdDaoSupport(interceptor).factory(dataSource);
    }

    private static void execute(String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.executeUpdate();
        }
    }

    private static long countOf(String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql);
             ResultSet rs = statement.executeQuery()) {
            return rs.next() ? rs.getLong(1) : -1L;
        }
    }
}