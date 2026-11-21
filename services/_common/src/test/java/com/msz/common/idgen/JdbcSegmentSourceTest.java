package com.msz.common.idgen;

import ch.vorburger.mariadb4j.DB;
import ch.vorburger.mariadb4j.DBConfigurationBuilder;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.sql.DataSource;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 号段表 DDL 与 {@link JdbcSegmentSource} 的真实库用例（MariaDB4j，MySQL 兼容语义）。
 *
 * <p>DDL 不另抄一份：本类从 classpath 读 {@code /db/id_allocator.sql} 并原样执行，
 * 因而「DDL 可执行」与「实现能读写它」由同一份产物取证。</p>
 */
class JdbcSegmentSourceTest {

    private static final String DDL_RESOURCE = "/db/id_allocator.sql";
    private static final String DB_NAME = "idgen";

    private static DB db;
    private static String jdbcUrl;
    private static DataSource dataSource;

    @BeforeAll
    static void startEmbeddedMariaDbAndApplyClasspathDdl() throws Exception {
        DBConfigurationBuilder builder = DBConfigurationBuilder.newBuilder();
        builder.setPort(0);
        String root = System.getProperty("user.dir") + File.separator + "target"
                + File.separator + "mariadb4j-idgen-" + System.nanoTime();
        builder.setBaseDir(root + File.separator + "base");
        builder.setDataDir(root + File.separator + "data");
        db = DB.newEmbeddedDB(builder.build());
        db.start();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try {
                db.stop();
            } catch (Exception ignored) {
                // JVM 退出阶段清理，忽略
            }
        }));

        int port = db.getConfiguration().getPort();
        jdbcUrl = "jdbc:mariadb://127.0.0.1:" + port + "/" + DB_NAME;
        try (Connection connection = DriverManager.getConnection(
                "jdbc:mariadb://127.0.0.1:" + port + "/mysql", "root", "");
             Statement statement = connection.createStatement()) {
            statement.executeUpdate("CREATE DATABASE IF NOT EXISTS " + DB_NAME + " DEFAULT CHARACTER SET utf8mb4");
        }
        List<String> statements = readDdlStatements();
        try (Connection connection = DriverManager.getConnection(jdbcUrl, "root", "");
             Statement statement = connection.createStatement()) {
            for (String sql : statements) {
                statement.executeUpdate(sql);
            }
        }
        dataSource = new UnpooledDataSource("org.mariadb.jdbc.Driver", jdbcUrl, "root", "");
    }

    @AfterEach
    void clearAllocatorRows() throws Exception {
        try (Connection connection = DriverManager.getConnection(jdbcUrl, "root", "");
             Statement statement = connection.createStatement()) {
            statement.executeUpdate("DELETE FROM " + JdbcSegmentSource.TABLE);
        }
    }

    @Test
    @DisplayName("3.1: 执行 classpath 上的 db/id_allocator.sql 并回显 DESCRIBE id_allocator")
    void ddlFromClasspathCreatesLeaseColumns() throws Exception {
        System.out.println("DDL_RESOURCE=" + DDL_RESOURCE);
        System.out.println("DDL_FILE=services/_common/src/main/resources/db/id_allocator.sql");
        System.out.println("DDL_URL=" + JdbcSegmentSourceTest.class.getResource(DDL_RESOURCE));

        List<String> columns = new ArrayList<>();
        try (Connection connection = DriverManager.getConnection(jdbcUrl, "root", "");
             Statement statement = connection.createStatement();
             ResultSet rs = statement.executeQuery("DESCRIBE " + JdbcSegmentSource.TABLE)) {
            while (rs.next()) {
                columns.add(rs.getString(1));
                System.out.println("DESCRIBE id_allocator | " + rs.getString(1) + " | " + rs.getString(2)
                        + " | null=" + rs.getString(3) + " | key=" + rs.getString(4));
            }
        }
        assertThat(columns)
                .as("租约所需字段：业务标签 / 当前最大号 / 步长 / 持有者标识 / 到期时间 / 更新时间")
                .containsExactly("biz_tag", "max_id", "step", "holder", "expire_at", "updated_at");

        List<String> primaryKeyColumns = new ArrayList<>();
        try (Connection connection = DriverManager.getConnection(jdbcUrl, "root", "");
             Statement statement = connection.createStatement();
             ResultSet rs = statement.executeQuery("SHOW KEYS FROM " + JdbcSegmentSource.TABLE)) {
            while (rs.next()) {
                if ("PRIMARY".equals(rs.getString("Key_name"))) {
                    primaryKeyColumns.add(rs.getString("Column_name"));
                }
            }
        }
        System.out.println("PRIMARY_KEY_COLUMNS=" + primaryKeyColumns);
        assertThat(primaryKeyColumns)
                .as("条件更新按 biz_tag 定位单行，主键必须就是 biz_tag（并发更新的行锁键）")
                .containsExactly("biz_tag");

        try (Connection connection = DriverManager.getConnection(jdbcUrl, "root", "");
             PreparedStatement ps = connection.prepareStatement(
                     "SELECT TABLE_COLLATION FROM information_schema.TABLES"
                             + " WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?")) {
            ps.setString(1, DB_NAME);
            ps.setString(2, JdbcSegmentSource.TABLE);
            try (ResultSet rs = ps.executeQuery()) {
                assertThat(rs.next()).isTrue();
                System.out.println("TABLE_COLLATION_ON_THIS_SERVER=" + rs.getString(1));
            }
        }
    }

    @Test
    @DisplayName("3.2: 8 实例并发领取 40 个号段，两两不相交且无空洞")
    void concurrentClaimsNeverOverlap() throws Exception {
        int instances = 8;
        int claimsPerInstance = 5;
        int step = 1000;
        ExecutorService pool = Executors.newFixedThreadPool(instances);
        CountDownLatch startLine = new CountDownLatch(1);
        List<Future<List<long[]>>> pending = new ArrayList<>();
        try {
            for (int i = 0; i < instances; i++) {
                JdbcSegmentSource source = new JdbcSegmentSource(dataSource, "instance-" + i, step, 20L, 10_000L);
                pending.add(pool.submit(() -> {
                    startLine.await();
                    List<long[]> claimed = new ArrayList<>();
                    for (int n = 0; n < claimsPerInstance; n++) {
                        claimed.add(source.nextRange("order_no"));
                    }
                    return claimed;
                }));
            }
            startLine.countDown();
            List<long[]> all = new ArrayList<>();
            for (Future<List<long[]>> future : pending) {
                all.addAll(future.get(120, TimeUnit.SECONDS));
            }
            all.sort(Comparator.comparingLong(range -> range[0]));
            assertThat(all).hasSize(instances * claimsPerInstance);

            long expectedStart = 1L;
            for (long[] range : all) {
                assertThat(range).hasSize(2);
                assertThat(range[1] - range[0] + 1L).as("每次领取长度等于步长").isEqualTo((long) step);
                assertThat(range[0]).as("与上一区间首尾相接：既无重叠也无空洞").isEqualTo(expectedStart);
                expectedStart = range[1] + 1L;
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("3.2: 同一实例 8 线程并发领取 160 个号段，靠条件更新保证两两不相交")
    void concurrentClaimsFromSameInstanceNeverOverlap() throws Exception {
        int threads = 8;
        int claimsPerThread = 20;
        int step = 1000;
        JdbcSegmentSource source = new JdbcSegmentSource(dataSource, "instance-shared", step, 20L, 20_000L);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch startLine = new CountDownLatch(1);
        List<Future<List<long[]>>> pending = new ArrayList<>();
        try {
            for (int i = 0; i < threads; i++) {
                pending.add(pool.submit(() -> {
                    startLine.await();
                    List<long[]> claimed = new ArrayList<>();
                    for (int n = 0; n < claimsPerThread; n++) {
                        claimed.add(source.nextRange("payment_no"));
                    }
                    return claimed;
                }));
            }
            startLine.countDown();
            List<long[]> all = new ArrayList<>();
            for (Future<List<long[]>> future : pending) {
                all.addAll(future.get(120, TimeUnit.SECONDS));
            }
            all.sort(Comparator.comparingLong(range -> range[0]));
            assertThat(all).hasSize(threads * claimsPerThread);

            long expectedStart = 1L;
            for (long[] range : all) {
                assertThat(range).hasSize(2);
                assertThat(range[1] - range[0] + 1L).as("每次领取长度等于步长").isEqualTo((long) step);
                assertThat(range[0]).as("与上一区间首尾相接：既无重叠也无空洞").isEqualTo(expectedStart);
                expectedStart = range[1] + 1L;
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("3.2: 同一实例连续领取首尾相接，租约字段落库")
    void sequentialClaimsAreContiguousAndWriteLease() throws Exception {
        JdbcSegmentSource source = new JdbcSegmentSource(dataSource, "instance-a", 500, 500L, 2000L);

        long[] first = source.nextRange("ticket_no");
        long[] second = source.nextRange("ticket_no");

        assertThat(first[0]).isEqualTo(1L);
        assertThat(first[1]).isEqualTo(500L);
        assertThat(second[0]).isEqualTo(first[1] + 1L);
        assertThat(second[1]).isEqualTo(1000L);

        try (Connection connection = DriverManager.getConnection(jdbcUrl, "root", "");
             PreparedStatement ps = connection.prepareStatement(
                     "SELECT max_id, step, holder, expire_at IS NOT NULL AS lease_end_at"
                             + " FROM " + JdbcSegmentSource.TABLE + " WHERE biz_tag = ?")) {
            ps.setString(1, "ticket_no");
            try (ResultSet rs = ps.executeQuery()) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getLong("max_id")).isEqualTo(1000L);
                assertThat(rs.getInt("step")).isEqualTo(500);
                assertThat(rs.getString("holder")).isEqualTo("instance-a");
                assertThat(rs.getBoolean("lease_end_at")).as("到期时间必须落库，否则租约无法判活").isTrue();
            }
        }
    }

    @Test
    @DisplayName("3.2: 他人租约存活期间不推进最大号，到期后接管并领到不相交区间")
    void liveForeignLeaseDelaysTakeoverUntilExpiry() throws Exception {
        long leaseMillis = 150L;
        JdbcSegmentSource first = new JdbcSegmentSource(dataSource, "instance-a", 1000, leaseMillis, 5000L);
        JdbcSegmentSource second = new JdbcSegmentSource(dataSource, "instance-b", 1000, leaseMillis, 5000L);

        long[] claimedByA = first.nextRange("review_id");

        long startedNanos = System.nanoTime();
        long[] claimedByB = second.nextRange("review_id");
        long waitedMillis = (System.nanoTime() - startedNanos) / 1_000_000L;

        System.out.println("LEASE_WAIT_MS=" + waitedMillis + " (lease=" + leaseMillis + "ms)");
        assertThat(waitedMillis)
                .as("B 必须等到 A 的租约到期才被允许推进 max_id")
                .isGreaterThanOrEqualTo(leaseMillis / 2L);
        assertThat(claimedByB[0])
                .as("接管后领取的区间与 A 已领区间不相交")
                .isEqualTo(claimedByA[1] + 1L);
    }

    private static List<String> readDdlStatements() throws Exception {
        try (InputStream in = JdbcSegmentSourceTest.class.getResourceAsStream(DDL_RESOURCE)) {
            assertThat(in).as("classpath 资源 %s 必须存在", DDL_RESOURCE).isNotNull();
            String ddl = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            StringBuilder withoutComments = new StringBuilder();
            for (String line : ddl.split("\\R")) {
                withoutComments.append(line.trim().startsWith("--") ? "" : line).append('\n');
            }
            List<String> statements = new ArrayList<>();
            for (String candidate : withoutComments.toString().split(";")) {
                String sql = candidate.trim();
                if (!sql.isEmpty()) {
                    statements.add(sql);
                }
            }
            return statements;
        }
    }
}
