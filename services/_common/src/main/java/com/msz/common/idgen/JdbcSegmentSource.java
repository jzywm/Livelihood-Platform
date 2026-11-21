package com.msz.common.idgen;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Objects;

/**
 * {@link SegmentSource} 的数据库实现：从 {@value #TABLE} 表领取号段，并用租约把多实例的领取串行化。
 *
 * <p>不引入分布式锁与连接池：一次领取只有「确保行存在 + 读当前最大号 + 条件更新」三步，
 * 占用的行锁就是串行化点；{@link DataSource} 由调用方注入，本类不接管事务（每条语句各自提交）。</p>
 *
 * <p>区间为什么不会重叠：{@code UPDATE ... WHERE biz_tag = ? AND max_id = ?} 是乐观 CAS，
 * 只有读到该 {@code max_id} 的那个实例能把它推进到 {@code max_id + step}，而 {@code max_id} 只增不减，
 * 因此每次成功领取的 {@code [max_id+1, max_id+step]} 与任何其他领取结果都不相交。</p>
 *
 * <p>租约为什么门控这次更新：{@code holder} / {@code expire_at} 让同一标签在同一时刻只有一位存活持有者，
 * 持有者失联（到期）后才由其他实例接管，「谁在推进 max_id」因此始终只有唯一答案，便于排障与取证。
 * 代价是持有者存活期间其他实例要等它到期，故缺省租约只取一次领取的量级（{@value #DEFAULT_LEASE_MILLIS}ms）
 * 而非秒级——L2 是兜底轨道，唯一性是红线，吞吐不是。</p>
 *
 * <p>时间一律取数据库时钟（{@code NOW(3)}），避免应用与库的时钟偏差把租约判活或判死。</p>
 */
public final class JdbcSegmentSource implements SegmentSource {

    /** 号段表名（DDL 见 {@code src/main/resources/db/id_allocator.sql}）。 */
    public static final String TABLE = "id_allocator";
    /** 缺省步长。 */
    public static final int DEFAULT_STEP = 1000;
    /** 缺省租约时长（毫秒）。 */
    public static final long DEFAULT_LEASE_MILLIS = 200L;
    /** 缺省领取等待预算（毫秒）。 */
    public static final long DEFAULT_WAIT_BUDGET_MILLIS = 2000L;

    private static final String ENSURE_ROW_SQL =
            "INSERT IGNORE INTO " + TABLE + " (biz_tag, max_id, step) VALUES (?, 0, ?)";
    private static final String READ_STATE_SQL =
            "SELECT max_id, step FROM " + TABLE + " WHERE biz_tag = ?";
    private static final String CLAIM_SQL =
            "UPDATE " + TABLE
                    + " SET max_id = ?, holder = ?,"
                    + " expire_at = DATE_ADD(NOW(3), INTERVAL ? MICROSECOND), updated_at = NOW(3)"
                    + " WHERE biz_tag = ? AND max_id = ?"
                    + " AND (holder = ? OR expire_at IS NULL OR expire_at <= NOW(3))";

    private final DataSource dataSource;
    private final String instanceId;
    private final int step;
    private final long leaseMicros;
    private final long waitBudgetMillis;

    public JdbcSegmentSource(DataSource dataSource, String instanceId) {
        this(dataSource, instanceId, DEFAULT_STEP, DEFAULT_LEASE_MILLIS, DEFAULT_WAIT_BUDGET_MILLIS);
    }

    public JdbcSegmentSource(DataSource dataSource, String instanceId, int step,
                             long leaseMillis, long waitBudgetMillis) {
        this.dataSource = Objects.requireNonNull(dataSource, "dataSource");
        this.instanceId = requireText(instanceId, "instanceId");
        if (step <= 0) {
            throw new IllegalArgumentException("step 必须为正，实际: " + step);
        }
        if (leaseMillis <= 0) {
            throw new IllegalArgumentException("leaseMillis 必须为正，实际: " + leaseMillis);
        }
        if (waitBudgetMillis <= 0) {
            throw new IllegalArgumentException("waitBudgetMillis 必须为正，实际: " + waitBudgetMillis);
        }
        this.step = step;
        this.leaseMicros = Math.multiplyExact(leaseMillis, 1000L);
        this.waitBudgetMillis = waitBudgetMillis;
    }

    @Override
    public long[] nextRange(String bizTag) {
        String tag = requireText(bizTag, "bizTag");
        long deadlineNanos = System.nanoTime() + waitBudgetMillis * 1_000_000L;
        while (true) {
            long[] range = tryClaim(tag);
            if (range != null) {
                return range;
            }
            if (System.nanoTime() >= deadlineNanos) {
                throw new IdGenException(
                        "号段领取超时：" + bizTag + " 的租约被其他实例持有超过 " + waitBudgetMillis + "ms");
            }
            awaitNextAttempt();
        }
    }

    /** 领取成功返回 {@code [start, end]}（含端点），条件更新未命中则返回 {@code null} 交回调用方重试。 */
    private long[] tryClaim(String bizTag) {
        try (Connection connection = dataSource.getConnection()) {
            try (PreparedStatement ensure = connection.prepareStatement(ENSURE_ROW_SQL)) {
                ensure.setString(1, bizTag);
                ensure.setInt(2, step);
                ensure.executeUpdate();
            }
            long currentMax;
            long rowStep;
            try (PreparedStatement read = connection.prepareStatement(READ_STATE_SQL)) {
                read.setString(1, bizTag);
                try (ResultSet rs = read.executeQuery()) {
                    if (!rs.next()) {
                        return null;
                    }
                    currentMax = rs.getLong(1);
                    rowStep = rs.getLong(2);
                }
            }
            long increment = rowStep > 0 ? rowStep : step;
            long nextMax = currentMax + increment;
            try (PreparedStatement claim = connection.prepareStatement(CLAIM_SQL)) {
                claim.setLong(1, nextMax);
                claim.setString(2, instanceId);
                claim.setLong(3, leaseMicros);
                claim.setString(4, bizTag);
                claim.setLong(5, currentMax);
                claim.setString(6, instanceId);
                if (claim.executeUpdate() != 1) {
                    return null;
                }
            }
            return new long[]{currentMax + 1, nextMax};
        } catch (SQLException e) {
            throw new IdGenException("号段领取失败：" + bizTag, e);
        }
    }

    private static void awaitNextAttempt() {
        try {
            Thread.sleep(2L);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IdGenException("号段领取等待被中断", e);
        }
    }

    private static String requireText(String value, String name) {
        if (value == null || value.isEmpty()) {
            throw new IllegalArgumentException(name + " 不能为空");
        }
        return value;
    }
}
