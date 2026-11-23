package com.msz.profile.domain.support;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

/**
 * 按月分表路由的<b>纯函数</b>（任务 2.4；design D1 / {@code er.md} §5.2~§5.3）。
 *
 * <p><b>唯一路由口径</b>：物理表名 = 逻辑表名 + {@code "_"} + 业务时间字段的 <b>UTC</b> 年月
 * （{@code yyyyMM}）。两张分表的业务时间字段不同：</p>
 * <ul>
 *   <li>{@code behavior_event} → 路由键 {@code created_at}（事件发生时间，UTC）；</li>
 *   <li>{@code behavior_daily_agg} → 路由键 {@code stat_date}（UTC 日历日）。</li>
 * </ul>
 *
 * <p><b>与运行期路由的关系</b>：真正改写 SQL 表名的是 {@code _common} 的
 * {@code MonthlyShardingInterceptor}（注册在 {@code repository/ProfileDaoSupport}，一个实例只认一张
 * 裸表名，故两张表各注册一个实例）。本类是同一口径的<b>可独立单测的纯函数镜像</b>：拦截器内部用
 * {@code YearMonth.format("yyyyMM")} 拼后缀，本类用同一规则，因此
 * 「路由键 → 月表后缀」可以脱库验证（跨年边界 202612 → 202701 可靠可续）；写入前的月表窗口校验也走这里。</p>
 *
 * <p><b>窗口外行为（明确约定，与 {@code _common} / ACC 范例的差异）</b>：{@code _common} 的拦截器只按
 * 年月改写、<b>不</b>校验物理表是否存在；ACC 的 {@code wallet_flow} 没有声明窗口。本服务的月表窗口由
 * V2 迁移定死（{@code SHARD_WINDOW=202512..202701}，首月完整建表 + 其余 13 张
 * {@code CREATE TABLE ... LIKE} 克隆），因此本类对窗口外的年月<b>抛
 * {@link IllegalStateException}</b>（明确失败，不静默路由到不存在的表）：
 * 窗口外要新增月表迁移，不在本变更范围（见 {@code openspec/changes/implement-profile-habits}）。</p>
 *
 * <p><b>无副作用</b>：不查库、不读配置、不依赖任何外层包（G-06：{@code domain/} 只能依赖 JDK）。</p>
 */
public final class MonthlyTableRoute {

    /** {@code behavior_event} 的逻辑表名（SQL 里写裸名，由拦截器改写为月表）。 */
    public static final String EVENT_TABLE = "behavior_event";

    /** {@code behavior_daily_agg} 的逻辑表名（同上）。 */
    public static final String AGG_TABLE = "behavior_daily_agg";

    /**
     * 月表窗口首月（{@code 202512}）：与 V2 迁移的 {@code SHARD_WINDOW=202512..202701} 逐字一致。
     *
     * <p>窗口 = {@code behavior_event} 的 12 个热月 + {@code behavior_daily_agg} 的 1 个月缓冲 +
     * 预建次月（{@code er.md} §5.2 / §7.4 / §7.5）。</p>
     */
    public static final YearMonth WINDOW_FIRST = YearMonth.of(2025, 12);

    /** 月表窗口末月（{@code 202701}）：覆盖跨年边界 {@code 202612 → 202701}。 */
    public static final YearMonth WINDOW_LAST = YearMonth.of(2027, 1);

    /** 月表后缀格式：与 {@code MonthlyShardingInterceptor} 的 {@code yyyyMM} 逐字一致。 */
    private static final DateTimeFormatter MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyyMM");

    private MonthlyTableRoute() {
    }

    /**
     * 事件路由键 {@code created_at} 所在年月（UTC；{@code er.md} §5.4：不依赖雪花 ID 内嵌时间戳）。
     *
     * @param utcCreatedAt 事件发生时间（UTC 墙钟，即 {@code behavior_event.created_at}）
     * @return UTC 年月（如 {@code 2026-12}）
     */
    public static YearMonth monthOfCreatedAt(LocalDateTime utcCreatedAt) {
        if (utcCreatedAt == null) {
            throw new IllegalArgumentException("按月分表缺少 createdAt（事件路由键）");
        }
        return YearMonth.from(utcCreatedAt);
    }

    /**
     * 事件路由键 {@code created_at} 所在年月（UTC）。
     *
     * @param createdAt 事件发生时刻（带时区语义的瞬时）
     * @return UTC 年月
     */
    public static YearMonth monthOfCreatedAt(Instant createdAt) {
        if (createdAt == null) {
            throw new IllegalArgumentException("按月分表缺少 createdAt（事件路由键）");
        }
        return YearMonth.from(createdAt.atZone(ZoneOffset.UTC));
    }

    /**
     * 聚合路由键 {@code stat_date} 所在年月（{@code stat_date} 本身即 UTC 日历日）。
     *
     * @param statDate 统计日（{@code behavior_daily_agg.stat_date}）
     * @return UTC 年月
     */
    public static YearMonth monthOfStatDate(LocalDate statDate) {
        if (statDate == null) {
            throw new IllegalArgumentException("按月分表缺少 statDate（聚合路由键）");
        }
        return YearMonth.from(statDate);
    }

    /**
     * 月表后缀（含前导下划线）：{@code 2026-12} → {@code "_202612"}。
     *
     * @param month 年月
     * @return 表名后缀
     */
    public static String suffix(YearMonth month) {
        if (month == null) {
            throw new IllegalArgumentException("按月分表缺少年月");
        }
        return "_" + month.format(MONTH_FORMAT);
    }

    /**
     * 事件物理表名：{@code createdAt} 的 UTC 年月 → {@code behavior_event_YYYYMM}。
     *
     * @param createdAt 事件发生时刻
     * @return 物理月表名
     * @throws IllegalStateException 年月落在月表窗口外（需新增迁移，本变更不覆盖）
     */
    public static String eventTable(Instant createdAt) {
        YearMonth month = monthOfCreatedAt(createdAt);
        requireInWindow(EVENT_TABLE, month);
        return EVENT_TABLE + suffix(month);
    }

    /**
     * 聚合物理表名：{@code statDate} 所在年月 → {@code behavior_daily_agg_YYYYMM}。
     *
     * @param statDate 统计日
     * @return 物理月表名
     * @throws IllegalStateException 年月落在月表窗口外（需新增迁移，本变更不覆盖）
     */
    public static String aggTable(LocalDate statDate) {
        YearMonth month = monthOfStatDate(statDate);
        requireInWindow(AGG_TABLE, month);
        return AGG_TABLE + suffix(month);
    }

    /**
     * 一个日期区间跨越的、<b>落在月表窗口内</b>的年月列表（升序，含首尾月）。
     *
     * <p><b>为什么需要它</b>：{@code behavior_daily_agg} 按月分表，一条跨月 SQL 无法命中多张物理表
     * （{@code _common} 的 {@code MonthlyShardingInterceptor} 一次只改写成一个表名），所以习惯重算读
     * 90 天滚动窗口时必须<b>逐月</b>发查询。本方法给出逐月的路由依据，窗口外的年月直接剔除
     * （冷数据不参与习惯计算，{@code er.md} §5.2 / §7.5），不抛异常——滚动窗口自然会扫到窗口之前的
     * 日期，那时「没有数据」才是正确语义。</p>
     *
     * @param from 区间起始日（含）
     * @param to   区间结束日（含）
     * @return 窗口内的年月（升序）；区间非法或完全落在窗口外时返回空列表
     */
    public static List<YearMonth> monthsInWindow(LocalDate from, LocalDate to) {
        if (from == null || to == null || to.isBefore(from)) {
            return List.of();
        }
        YearMonth first = monthOfStatDate(from);
        YearMonth last = monthOfStatDate(to);
        if (last.isBefore(WINDOW_FIRST) || first.isAfter(WINDOW_LAST)) {
            return List.of();
        }
        YearMonth cursor = first.isBefore(WINDOW_FIRST) ? WINDOW_FIRST : first;
        YearMonth end = last.isAfter(WINDOW_LAST) ? WINDOW_LAST : last;
        List<YearMonth> months = new ArrayList<>();
        while (!cursor.isAfter(end)) {
            months.add(cursor);
            cursor = cursor.plusMonths(1);
        }
        return List.copyOf(months);
    }

    /** 年月是否落在 V2 迁移建出的月表窗口内（闭区间 {@code 202512..202701}）。 */
    public static boolean inWindow(YearMonth month) {
        return month != null && !month.isBefore(WINDOW_FIRST) && !month.isAfter(WINDOW_LAST);
    }

    /**
     * 月表窗口守卫：窗口外<b>明确失败</b>，不静默路由到不存在的物理表。
     *
     * @param logicalTable 逻辑表名（只用于异常信息）
     * @param month        目标年月
     * @throws IllegalStateException 窗口外
     */
    public static void requireInWindow(String logicalTable, YearMonth month) {
        if (inWindow(month)) {
            return;
        }
        throw new IllegalStateException(
                "月表窗口外：" + logicalTable + " 的 " + (month == null ? "未知年月" : month.format(MONTH_FORMAT))
                        + " 不在 " + WINDOW_FIRST.format(MONTH_FORMAT) + ".." + WINDOW_LAST.format(MONTH_FORMAT)
                        + "（需新增月表迁移，不在本变更范围）");
    }
}