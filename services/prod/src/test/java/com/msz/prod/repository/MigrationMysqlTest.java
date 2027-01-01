package com.msz.prod.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.LinkedHashSet;
import java.util.Set;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 3.1 的真实 MySQL 验收：对配置的库执行 Flyway 迁移，断言<b>建表结果</b>与<b>种子行数</b>。
 *
 * <p><b>默认跳过</b>（与 {@code services/profile} 的 {@code ProfileRepositoryMysqlTest} 同口径；
 * 本机未装 Docker，故不引 Testcontainers）：设 {@code PROD_IT_MYSQL=true} 才执行，
 * 缺省连接 {@code jdbc:mysql://127.0.0.1:3306/prod}，可用系统属性覆盖：
 * {@code -Dprod.it.url=... -Dprod.it.user=... -Dprod.it.password=...}。</p>
 *
 * <p><b>副作用说明</b>：本用例只做「前向迁移」——在目标库执行 {@code V1} / {@code V2} / {@code V3} / {@code V4}
 * 并读回元数据，<b>不删表、不删行</b>（迁移脚本本身即部署物，清理它反而破坏「可重复执行」的取证）；
 * 由于四个脚本都幂等（{@code CREATE TABLE} 由 Flyway 版本表去重、种子行 {@code ON DUPLICATE KEY UPDATE}、
 * V4 的 {@code ALTER TABLE} 由版本表去重），本用例可重复执行。报告里未设开关时必须记作 <b>skipped</b>，
 * 不得记作 passed。</p>
 */
@EnabledIfEnvironmentVariable(named = "PROD_IT_MYSQL", matches = "true")
class MigrationMysqlTest {

    /** 缺省连接串：本地 MySQL 的 {@code prod} 库（口令缺省空，真实值由系统属性注入）。 */
    private static final String DEFAULT_URL =
            "jdbc:mysql://127.0.0.1:3306/prod?useSSL=false&serverTimezone=UTC&allowPublicKeyRetrieval=true";

    /** 13 张收藏月表（与 {@code V2__favorite_monthly_tables.sql} 的月份集合一致）。 */
    private static final Set<String> FAVORITE_TABLES = Set.of(
            "favorite_202611", "favorite_202612",
            "favorite_202701", "favorite_202702", "favorite_202703", "favorite_202704",
            "favorite_202705", "favorite_202706", "favorite_202707", "favorite_202708",
            "favorite_202709", "favorite_202710", "favorite_202711");

    @Test
    @DisplayName("Flyway 迁移后：6 张业务表（含 13 张月表）存在、inquiry 有 status/responded_at、种子行 ≥1")
    void migrationsCreateSixBusinessTablesAndSeedBindings() throws SQLException {
        DataSource dataSource = dataSource();
        Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .baselineVersion("0")
                .load()
                .migrate();

        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {

            assertThat(versionsOf(statement))
                    .as("Flyway 版本表须记录 V1~V6（重复执行不重复应用）")
                    .contains("1", "2", "3", "4", "5", "6");

            Set<String> tables = tablesOf(statement);
            assertThat(tables)
                    .as("5 张不分片表 + 13 张收藏月表")
                    .contains("item", "inquiry", "seckill_activity", "seckill_sku", "supplier_binding")
                    .containsAll(FAVORITE_TABLES);

            assertThat(columnsOf(statement, "inquiry"))
                    .as("er.md §6.3：回应状态位与回应时间两列")
                    .contains("status", "responded_at");
            assertThat(indexNamesOf(statement, "supplier_binding"))
                    .as("er.md §7.7：account_id 主键 + idx_supplier_id 普通索引")
                    .contains("PRIMARY", "idx_supplier_id");
            assertThat(columnsOf(statement, "supplier_binding"))
                    .as("er.md §6.7 + V4 迁移：取货点三列（detail / lng / lat）")
                    .contains("pickup_detail", "pickup_lng", "pickup_lat");
            assertThat(columnsOf(statement, "supplier_binding"))
                    .as("er.md §6.7 + V6 迁移：信用主体号权威映射列（P-66 方案②）")
                    .contains("cred_subject_id");
            assertThat(countOf(statement,
                    "SELECT COUNT(*) FROM information_schema.columns "
                            + "WHERE table_schema = DATABASE() AND table_name = 'supplier_binding' "
                            + "AND column_name IN ('pickup_detail', 'pickup_lng', 'pickup_lat', 'cred_subject_id') "
                            + "AND is_nullable = 'YES' AND column_default IS NULL"))
                    .as("取货点三列与 cred_subject_id 必须可空且无默认值（未登记即空，不得占位）")
                    .isEqualTo(4);
            assertThat(indexNamesOf(statement, "seckill_sku"))
                    .as("er.md §7.6：uk_activity_spec 唯一键")
                    .contains("PRIMARY", "uk_activity_spec");
            assertThat(indexNamesOf(statement, "favorite_202611"))
                    .as("er.md §7.2：月表的两个二级索引")
                    .contains("PRIMARY", "idx_account_created", "uk_account_target");

            assertThat(countOf(statement, "SELECT COUNT(*) FROM supplier_binding"))
                    .as("V3 种子行（er.md §7.7：绑定行由初始化/运维登记）")
                    .isGreaterThanOrEqualTo(1);
            assertThat(countOf(statement,
                    "SELECT COUNT(*) FROM supplier_binding WHERE status = 'ACTIVE'"))
                    .as("种子至少一条 ACTIVE（可解析出供应商归属）")
                    .isGreaterThanOrEqualTo(1);
        }
    }

    private static DataSource dataSource() {
        return new DriverManagerDataSource(
                System.getProperty("prod.it.url", DEFAULT_URL),
                System.getProperty("prod.it.user", "root"),
                System.getProperty("prod.it.password", ""));
    }

    private static Set<String> versionsOf(Statement statement) throws SQLException {
        Set<String> versions = new LinkedHashSet<>();
        try (ResultSet rs = statement.executeQuery(
                "SELECT version FROM flyway_schema_history WHERE success = 1")) {
            while (rs.next()) {
                versions.add(rs.getString(1));
            }
        }
        return versions;
    }

    private static Set<String> tablesOf(Statement statement) throws SQLException {
        Set<String> names = new LinkedHashSet<>();
        try (ResultSet rs = statement.executeQuery(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()")) {
            while (rs.next()) {
                names.add(rs.getString(1).toLowerCase());
            }
        }
        return names;
    }

    private static Set<String> columnsOf(Statement statement, String table) throws SQLException {
        Set<String> names = new LinkedHashSet<>();
        try (ResultSet rs = statement.executeQuery(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = DATABASE() AND table_name = '" + table + "'")) {
            while (rs.next()) {
                names.add(rs.getString(1).toLowerCase());
            }
        }
        return names;
    }

    private static Set<String> indexNamesOf(Statement statement, String table) throws SQLException {
        Set<String> names = new LinkedHashSet<>();
        try (ResultSet rs = statement.executeQuery(
                "SELECT DISTINCT index_name FROM information_schema.statistics "
                        + "WHERE table_schema = DATABASE() AND table_name = '" + table + "'")) {
            while (rs.next()) {
                names.add(rs.getString(1).toLowerCase());
            }
        }
        return names;
    }

    private static long countOf(Statement statement, String sql) throws SQLException {
        try (ResultSet rs = statement.executeQuery(sql)) {
            return rs.next() ? rs.getLong(1) : -1L;
        }
    }
}
