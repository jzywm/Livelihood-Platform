package com.msz.profile.domain.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.4 验收：按月分表<b>纯函数</b>路由（{@link MonthlyTableRoute}）——不连 MySQL、不启 Spring。
 *
 * <p><b>覆盖点</b>：</p>
 * <ul>
 *   <li>表名后缀规则：{@code <裸表名> + "_" + yyyyMM}（{@code er.md} §5.2~§5.3）；</li>
 *   <li>两张分表的路由键不同：{@code behavior_event} 按 {@code created_at}、
 *       {@code behavior_daily_agg} 按 {@code stat_date}；</li>
 *   <li>跨年边界：{@code 202612 → 202701} 连续、按 UTC 归月（{@code 2026-12-31T23:59:59Z} 仍在
 *       {@code _202612}，{@code 2027-01-01T00:00:00Z} 进 {@code _202701}）；</li>
 *   <li>月表窗口：常量与 V2 迁移的 {@code SHARD_WINDOW} 逐字一致；窗口外<b>明确抛异常</b>；</li>
 *   <li>路由键缺失 → {@link IllegalArgumentException}（不静默取当前时间）。</li>
 * </ul>
 */
class MonthlyTableRouteTest {

    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyyMM");

    @Test
    @DisplayName("2.4 后缀纯规则：yyyyMM + 前导下划线，跨年按自然月进位")
    void suffixIsPureYearMonth() {
        assertThat(MonthlyTableRoute.suffix(YearMonth.of(2025, 12))).isEqualTo("_202512");
        assertThat(MonthlyTableRoute.suffix(YearMonth.of(2026, 1))).isEqualTo("_202601");
        assertThat(MonthlyTableRoute.suffix(YearMonth.of(2026, 12))).isEqualTo("_202612");
        assertThat(MonthlyTableRoute.suffix(YearMonth.of(2027, 1))).isEqualTo("_202701");
        assertThat(YearMonth.of(2026, 12).plusMonths(1))
                .as("跨年边界：2026 年 12 月的下一个月是 2027 年 1 月")
                .isEqualTo(YearMonth.of(2027, 1));
    }

    @Test
    @DisplayName("2.4 事件按 created_at 路由：behavior_event_YYYYMM（UTC 年月）")
    void eventTableRoutesByCreatedAt() {
        assertThat(MonthlyTableRoute.eventTable(Instant.parse("2026-11-22T10:00:00Z")))
                .isEqualTo("behavior_event_202611");
        assertThat(MonthlyTableRoute.eventTable(Instant.parse("2025-12-01T00:00:00Z")))
                .isEqualTo("behavior_event_202512");
        assertThat(MonthlyTableRoute.eventTable(Instant.parse("2026-12-31T23:59:59.999Z")))
                .as("UTC 年内最后一毫秒仍在 202612")
                .isEqualTo("behavior_event_202612");
        assertThat(MonthlyTableRoute.eventTable(Instant.parse("2027-01-01T00:00:00Z")))
                .as("跨年边界：进入 202701")
                .isEqualTo("behavior_event_202701");
    }

    @Test
    @DisplayName("2.4 聚合按 stat_date 路由：behavior_daily_agg_YYYYMM（UTC 日历日）")
    void aggTableRoutesByStatDate() {
        assertThat(MonthlyTableRoute.aggTable(LocalDate.of(2026, 11, 22)))
                .isEqualTo("behavior_daily_agg_202611");
        assertThat(MonthlyTableRoute.aggTable(LocalDate.of(2026, 12, 31)))
                .isEqualTo("behavior_daily_agg_202612");
        assertThat(MonthlyTableRoute.aggTable(LocalDate.of(2027, 1, 1)))
                .as("跨年边界：stat_date 2027-01-01 落 202701")
                .isEqualTo("behavior_daily_agg_202701");
    }

    @Test
    @DisplayName("2.4 归月按 UTC 而非本地时区：+08:00 的 1 月 1 日 07:00 = 202612（UTC 仍在 12 月）")
    void routingUsesUtcNotLocalZone() {
        // 2026-12-31T23:30:00Z 在 Asia/Shanghai 已是 2027-01-01 07:30，但路由必须按 UTC 落 202612
        Instant instant = Instant.parse("2026-12-31T23:30:00Z");
        assertThat(MonthlyTableRoute.monthOfCreatedAt(instant)).isEqualTo(YearMonth.of(2026, 12));
        assertThat(MonthlyTableRoute.eventTable(instant)).isEqualTo("behavior_event_202612");
        // 实体里的 created_at 就是 UTC 墙钟（LocalDateTime），两条入口必须同一个月
        LocalDateTime utc = LocalDateTime.ofInstant(instant, java.time.ZoneOffset.UTC);
        assertThat(MonthlyTableRoute.monthOfCreatedAt(utc)).isEqualTo(YearMonth.of(2026, 12));
    }

    @Test
    @DisplayName("2.4 窗口常量与 V2 迁移的 SHARD_WINDOW=202512..202701 逐字一致（14 个月连续）")
    void windowMatchesMigrationHeader() throws IOException {
        Pattern window = Pattern.compile("SHARD_WINDOW=(\\d{6})\\.\\.(\\d{6})");
        Matcher matcher = window.matcher(Files.readString(migrationPath()));
        assertThat(matcher.find()).as("V2 迁移头部必须声明 SHARD_WINDOW=YYYYMM..YYYYMM").isTrue();
        assertThat(YearMonth.parse(matcher.group(1), MONTH)).isEqualTo(MonthlyTableRoute.WINDOW_FIRST);
        assertThat(YearMonth.parse(matcher.group(2), MONTH)).isEqualTo(MonthlyTableRoute.WINDOW_LAST);

        List<String> months = new ArrayList<>();
        for (YearMonth month = MonthlyTableRoute.WINDOW_FIRST;
                !month.isAfter(MonthlyTableRoute.WINDOW_LAST); month = month.plusMonths(1)) {
            assertThat(MonthlyTableRoute.inWindow(month)).as("%s 必须在窗口内", month).isTrue();
            months.add(month.format(MONTH));
        }
        assertThat(months).hasSize(14).contains("202512", "202612", "202701");
        assertThat(months.indexOf("202701") - months.indexOf("202612")).isEqualTo(1);
    }

    @Test
    @DisplayName("2.4 窗口外：inWindow=false 且表名函数明确抛异常（需新增迁移，本变更不覆盖）")
    void outsideWindowFailsExplicitly() {
        assertThat(MonthlyTableRoute.inWindow(YearMonth.of(2025, 11))).isFalse();
        assertThat(MonthlyTableRoute.inWindow(YearMonth.of(2027, 2))).isFalse();
        assertThat(MonthlyTableRoute.inWindow(null)).isFalse();
        assertThat(MonthlyTableRoute.inWindow(MonthlyTableRoute.WINDOW_FIRST)).isTrue();
        assertThat(MonthlyTableRoute.inWindow(MonthlyTableRoute.WINDOW_LAST)).isTrue();

        assertThatThrownBy(() -> MonthlyTableRoute.eventTable(Instant.parse("2027-02-01T00:00:00Z")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("月表窗口外")
                .hasMessageContaining("behavior_event")
                .hasMessageContaining("202512..202701");
        assertThatThrownBy(() -> MonthlyTableRoute.aggTable(LocalDate.of(2025, 11, 30)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("月表窗口外")
                .hasMessageContaining("behavior_daily_agg");
    }

    @Test
    @DisplayName("2.4 路由键缺失：明确抛 IllegalArgumentException，不静默取当前时间")
    void missingRouteKeyRejected() {
        assertThatThrownBy(() -> MonthlyTableRoute.eventTable(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("createdAt");
        assertThatThrownBy(() -> MonthlyTableRoute.aggTable(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("statDate");
        assertThatThrownBy(() -> MonthlyTableRoute.suffix(null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("2.4 窗口内 14 个月：两张分表的物理表名逐月可由纯规则推出")
    void everyWindowMonthIsRoutable() {
        for (YearMonth month = MonthlyTableRoute.WINDOW_FIRST;
                !month.isAfter(MonthlyTableRoute.WINDOW_LAST); month = month.plusMonths(1)) {
            LocalDate firstDay = month.atDay(1);
            Instant noonUtc = firstDay.plusDays(12).atTime(12, 0).toInstant(java.time.ZoneOffset.UTC);
            assertThat(MonthlyTableRoute.eventTable(noonUtc))
                    .isEqualTo(MonthlyTableRoute.EVENT_TABLE + "_" + month.format(MONTH));
            assertThat(MonthlyTableRoute.aggTable(firstDay))
                    .isEqualTo(MonthlyTableRoute.AGG_TABLE + "_" + month.format(MONTH));
        }
    }

    /** 迁移脚本路径：兼容模块目录与仓库根两种工作目录。 */
    private static Path migrationPath() {
        Path direct = Path.of("src/main/resources/db/migration/V2__profile_habit_schema.sql");
        return Files.exists(direct)
                ? direct
                : Path.of("services/profile").resolve("src/main/resources/db/migration/V2__profile_habit_schema.sql");
    }
}