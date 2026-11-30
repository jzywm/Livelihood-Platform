package com.msz.trade.infrastructure.sharding;

import com.msz.trade.application.order.OrderMonthLocator;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * {@link OrderMonthLocator} 的实现：从 {@code information_schema.tables} 读出当前库已存在的
 * {@code order_YYYYMM} 月表（Ruling 2）。
 *
 * <p><b>为什么不从雪花 ID 反推月份</b>：er.md §5.4 明令 L2 号段兜底期间主键<b>不含时间戳</b>，
 * 且分表路由只看业务字段 {@code created_at}；拿 ID 前 41 位当时间的做法在回拨切号段后会把订单
 * 定位到错误的月表（或干脆查不到）。故这里只查「现有哪些月表」。</p>
 *
 * <p><b>缓存 ≤60s</b>：月表按月新增，30s 的短缓存足够让新表在两次刷新内可见，同时避免每个请求
 * 都打一次 information_schema。缓存未命中/过期时重新查库；查库失败<b>不</b>吞异常（上层按 500 处理），
 * 避免把「库不可用」伪装成「订单不存在」（404 会误导前端）。
 * 缓存只保存成功结果——失败时不会把空列表写进缓存。</p>
 *
 * <p><b>{@code table_schema} 的来源</b>：取连接自身的 catalog（数据源 URL 指向的库），不硬编码库名、
 * 不假设 {@code DATABASE()} 非空。</p>
 */
public final class OrderMonthCatalog implements OrderMonthLocator {

    /** 现有月表查询：只在当前库、且严格匹配 {@code order_} + 6 位数字。 */
    static final String MONTH_TABLE_SQL = "SELECT table_name FROM information_schema.tables "
            + "WHERE table_schema = ? AND table_name REGEXP '^order_[0-9]{6}$'";

    /** 月表后缀格式（与 {@code MonthlyShardingInterceptor} 的 {@code yyyyMM} 逐字一致）。 */
    private static final DateTimeFormatter SUFFIX_FORMAT = DateTimeFormatter.ofPattern("yyyyMM");

    private static final Logger log = LoggerFactory.getLogger(OrderMonthCatalog.class);

    /** 缺省缓存时长：30s（≤60s，见 Ruling 2）。 */
    public static final long DEFAULT_CACHE_MILLIS = 30_000L;

    private final DataSource dataSource;

    private final long cacheMillis;

    /** 最近一次成功快照（不可变；null = 尚未加载）。 */
    private volatile Snapshot snapshot;

    /**
     * @param dataSource  TRADE 数据源
     * @param cacheMillis 缓存时长（毫秒，必须为正；缺省 30000）
     */
    public OrderMonthCatalog(DataSource dataSource, long cacheMillis) {
        this.dataSource = Objects.requireNonNull(dataSource, "dataSource");
        if (cacheMillis <= 0) {
            throw new IllegalArgumentException("cacheMillis must be positive: " + cacheMillis);
        }
        this.cacheMillis = cacheMillis;
    }

    @Override
    public List<YearMonth> orderMonths() {
        Snapshot current = snapshot;
        long now = System.nanoTime();
        if (current != null && now - current.loadedAtNanos() < cacheMillis * 1_000_000L) {
            return current.months();
        }
        List<YearMonth> months = loadMonths();
        snapshot = new Snapshot(months, now);
        return months;
    }

    /** 真查一次 information_schema（失败直接抛出，不缓存空结果）。 */
    private List<YearMonth> loadMonths() {
        List<YearMonth> months = new ArrayList<>();
        try (Connection connection = dataSource.getConnection()) {
            String schema = connection.getCatalog();
            try (PreparedStatement statement = connection.prepareStatement(MONTH_TABLE_SQL)) {
                statement.setString(1, schema);
                try (ResultSet resultSet = statement.executeQuery()) {
                    while (resultSet.next()) {
                        YearMonth month = parseMonth(resultSet.getString(1));
                        if (month != null) {
                            months.add(month);
                        }
                    }
                }
            }
        } catch (SQLException e) {
            throw new IllegalStateException("读取订单月表目录失败（information_schema），schema 未知", e);
        }
        months.sort(null);
        log.debug("订单月表目录已刷新 schema={} months={}", months.size(), months);
        return List.copyOf(months);
    }

    /** {@code order_202611} → {@link YearMonth}；后缀不是合法月份返回 {@code null}（跳过而非报错）。 */
    private static YearMonth parseMonth(String tableName) {
        if (tableName == null || tableName.length() != "order_".length() + 6) {
            return null;
        }
        String suffix = tableName.substring("order_".length());
        try {
            return YearMonth.parse(suffix, SUFFIX_FORMAT);
        } catch (DateTimeParseException e) {
            log.warn("跳过非法月表名（后缀不是 yyyyMM）：{}", tableName);
            return null;
        }
    }

    /** 缓存快照：不可变月份列表 + 加载时刻（{@code System.nanoTime()}，不受墙钟跳变影响）。 */
    private record Snapshot(List<YearMonth> months, long loadedAtNanos) {
    }
}