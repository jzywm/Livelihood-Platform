package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.infrastructure.schedule.JdbcTaskLease;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 5.1 的<b>真库</b>验收：{@code scheduled_task_lease} 上的抢租约 / 续租 / 释放 / 过期接管。
 *
 * <p><b>为什么必须真库</b>：本组被父裁决钉死的三点，只有 MySQL 能证明——</p>
 * <ol>
 *   <li>「抢到」的判据是<b>回读</b>（行存在且 {@code holder = 自己} 且 {@code expires_at > NOW(3)}），
 *       不是 {@code INSERT ... ON DUPLICATE KEY UPDATE} 的 affectedRows 三态（G5）；</li>
 *   <li>过期接管靠 {@code WHERE expires_at <= NOW(3) OR holder = 自己} 这条<b>条件更新</b>，
 *       未过期的他人租约抢不走；</li>
 *   <li>两个线程同时抢，MySQL 的行锁保证<b>至多一个</b>成功（单进程内的锁证明不了多副本）。</li>
 * </ol>
 *
 * <p><b>库生命周期</b>：{@code DROP/CREATE DATABASE trade_lease_it} + 生产 Flyway 迁移；不碰任何其它库
 * （{@code trade} 起服库 / {@code trade_it} / {@code trade_boot} 互不干扰）。每个用例前清空租约表。</p>
 */
@EnabledIfEnvironmentVariable(named = "TRADE_IT_MYSQL", matches = "true")
@DisplayName("任务 5.1：数据库租约（抢到/续租/释放/过期接管/并发只有一个）")
class ScheduledTaskLeaseMysqlTest {

    private static final String HOST = System.getProperty("trade.it.host", "127.0.0.1:3307");
    private static final String DATABASE = "trade_lease_it";
    private static final String USER = System.getProperty("trade.it.user", "root");
    private static final String PASSWORD = System.getProperty("trade.it.password", "");

    private static final String TASK = "trade.order-auto-flow";
    private static final Duration TTL = Duration.ofMinutes(5);

    private static ScheduledTaskLeaseDao leaseDao;
    private static JdbcTaskLease lease;

    @BeforeAll
    static void migrateFreshDatabase() throws SQLException {
        recreateDatabase();
        Flyway.configure()
                .dataSource(jdbcUrl(), USER, PASSWORD)
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .load()
                .migrate();
        DataSource dataSource = new DriverManagerDataSource(jdbcUrl(), USER, PASSWORD);
        TradeShardingConfiguration configuration = new TradeShardingConfiguration();
        var sessionFactory = new TradeDaoSupport(
                configuration.orderMonthlyShardingInterceptor(),
                configuration.escrowMonthlyShardingInterceptor()).factory(dataSource);
        leaseDao = new ScheduledTaskLeaseDao(sessionFactory);
        lease = new JdbcTaskLease(leaseDao);
    }

    @BeforeEach
    void clearLeaseTable() throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.executeUpdate("DELETE FROM scheduled_task_lease");
        }
    }

    @Test
    @DisplayName("首抢成功；未过期的他人租约抢不走（返回 false 且 holder 不变）")
    void firstInstanceWinsUntilRelease() throws SQLException {
        assertThat(lease.tryAcquire(TASK, "instance-a", TTL)).isTrue();
        assertThat(lease.tryAcquire(TASK, "instance-b", TTL))
                .as("未过期的他人租约抢不走").isFalse();

        assertThat(holderOf(TASK)).isEqualTo("instance-a");
        assertThat(rowCount(TASK)).as("task_name 是主键，同一任务全局至多一行").isEqualTo(1);
    }

    @Test
    @DisplayName("自己持有期间重复抢返回 true（续租）——G5 指出的 affectedRows=0 陷阱在这里是「抢到」")
    void reacquireWhileHoldingIsStillHeld() throws SQLException {
        assertThat(lease.tryAcquire(TASK, "instance-a", TTL)).isTrue();

        assertThat(lease.tryAcquire(TASK, "instance-a", TTL))
                .as("持有者是自己且未过期 = 仍然持有（不能因 affectedRows=0 判成没抢到）").isTrue();
        assertThat(holderOf(TASK)).isEqualTo("instance-a");
    }

    @Test
    @DisplayName("跑完释放：删掉自己的行，下一轮/其它实例立刻能抢到")
    void releaseFreesLeaseImmediately() throws SQLException {
        assertThat(lease.tryAcquire(TASK, "instance-a", TTL)).isTrue();

        lease.release(TASK, "instance-a");

        assertThat(rowCount(TASK)).as("释放 = 删行，不必等 TTL").isZero();
        assertThat(lease.tryAcquire(TASK, "instance-b", TTL)).isTrue();
        assertThat(holderOf(TASK)).isEqualTo("instance-b");
    }

    @Test
    @DisplayName("只释放自己的租约：非持有者 release 不删行、不影响真正的持有者")
    void releaseByNonHolderIsNoOp() throws SQLException {
        assertThat(lease.tryAcquire(TASK, "instance-a", TTL)).isTrue();

        assertThat(leaseDao.release(TASK, "instance-b")).as("不是自己的租约删不到").isZero();

        assertThat(holderOf(TASK)).isEqualTo("instance-a");
        assertThat(lease.tryAcquire(TASK, "instance-b", TTL)).isFalse();
    }

    @Test
    @DisplayName("过期可接管：崩溃实例留下的过期租约被下一个实例显式接管（WHERE expires_at <= NOW(3)）")
    void expiredLeaseIsTakenOver() throws SQLException {
        seedExpiredLease(TASK, "crashed-instance", 5);
        assertThat(holderOf(TASK)).isEqualTo("crashed-instance");

        assertThat(lease.tryAcquire(TASK, "instance-a", TTL)).as("过期租约可接管").isTrue();
        assertThat(holderOf(TASK)).isEqualTo("instance-a");
        assertThat(rowCount(TASK)).isEqualTo(1);
    }

    @Test
    @DisplayName("两线程同时抢同一任务：只有一个抢到，另一个返回 false，表里只有赢家那一行")
    void twoThreadsRaceExactlyOneWins() throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        List<Boolean> results = new ArrayList<>();
        List<Thread> threads = new ArrayList<>();
        for (String holder : List.of("instance-a", "instance-b")) {
            JdbcTaskLease contender = new JdbcTaskLease(leaseDao);
            Thread thread = new Thread(() -> {
                try {
                    start.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
                boolean acquired = contender.tryAcquire(TASK, holder, TTL);
                synchronized (results) {
                    results.add(acquired);
                }
            }, holder);
            threads.add(thread);
            thread.start();
        }
        start.countDown();
        for (Thread thread : threads) {
            thread.join(TimeUnit.SECONDS.toMillis(20));
            assertThat(thread.isAlive()).as("抢租约不得长时间阻塞").isFalse();
        }

        assertThat(results).hasSize(2);
        assertThat(results).as("并发下恰好一个抢到").containsExactlyInAnyOrder(true, false);
        assertThat(rowCount(TASK)).isEqualTo(1);
        assertThat(List.of("instance-a", "instance-b")).contains(holderOf(TASK));
    }

    // ------------------------------------------------------------------
    // 工具
    // ------------------------------------------------------------------

    /** 直接读表看 holder（不复用生产 DAO，避免为用例额外开生产方法）。 */
    private static String holderOf(String task) throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT holder FROM scheduled_task_lease WHERE task_name = ?")) {
            statement.setString(1, task);
            try (ResultSet resultSet = statement.executeQuery()) {
                return resultSet.next() ? resultSet.getString(1) : null;
            }
        }
    }

    private static int rowCount(String task) throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             PreparedStatement statement = connection.prepareStatement(
                     "SELECT COUNT(*) FROM scheduled_task_lease WHERE task_name = ?")) {
            statement.setString(1, task);
            try (ResultSet resultSet = statement.executeQuery()) {
                return resultSet.next() ? resultSet.getInt(1) : 0;
            }
        }
    }

    /** 造一条「已过期」的租约（模拟持有者崩溃、没来得及释放）。 */
    private static void seedExpiredLease(String task, String holder, int secondsAgo) throws SQLException {
        try (Connection connection = DriverManager.getConnection(jdbcUrl(), USER, PASSWORD);
             PreparedStatement statement = connection.prepareStatement(
                     "INSERT INTO scheduled_task_lease (task_name, holder, expires_at, updated_at) "
                             + "VALUES (?, ?, TIMESTAMPADD(SECOND, ?, NOW(3)), NOW(3))")) {
            statement.setString(1, task);
            statement.setString(2, holder);
            statement.setInt(3, -secondsAgo);
            assertThat(statement.executeUpdate()).isEqualTo(1);
        }
    }

    private static void recreateDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection(serverUrl(), USER, PASSWORD);
             Statement statement = connection.createStatement()) {
            statement.execute("DROP DATABASE IF EXISTS `" + DATABASE + "`");
            statement.execute("CREATE DATABASE `" + DATABASE + "` DEFAULT CHARACTER SET utf8mb4");
        }
    }

    private static String serverUrl() {
        return "jdbc:mysql://" + HOST + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC";
    }

    private static String jdbcUrl() {
        return "jdbc:mysql://" + HOST + "/" + DATABASE
                + "?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false"
                + "&allowPublicKeyRetrieval=true";
    }
}