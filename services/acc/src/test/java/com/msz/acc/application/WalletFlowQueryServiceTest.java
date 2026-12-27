package com.msz.acc.application;

import com.msz.acc.pojo.entity.WalletFlow;
import com.msz.acc.pojo.bo.WalletFlowTypeAggregate;
import com.msz.acc.domain.service.ShardingRouter;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.WalletFlowMapper;
import com.msz.common.api.PageResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.RecordComponent;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import com.msz.acc.pojo.bo.WalletSummary;

/**
 * WalletFlowQueryServiceTest（UT-B06/B07/B09 口径）：跨月命中 3 表且合并排序不重不漏；
 * 无日期默认 12 热表；summary 聚合正确且返回类型无 balance 字段；pageSize 超 100 截断。
 */
class WalletFlowQueryServiceTest {

    private static final Instant NOW = Instant.parse("2026-01-15T00:00:00Z");

    private WalletFlowMapper mapper;
    private WalletFlowQueryService service;

    @BeforeEach
    void setUp() {
        mapper = mock(WalletFlowMapper.class);
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        service = new WalletFlowQueryService(mapper, new ShardingRouter(), clock);
    }

    @Test
    @DisplayName("UT-B06: 跨月 2025-11~2026-01 命中 3 表且合并排序不重不漏")
    void ut_crossMonthMergesThreeTables() {
        List<String> tables = List.of("wallet_flow_202511", "wallet_flow_202512", "wallet_flow_202601");
        WalletFlow d = flow(4L, "PAYROLL", Instant.parse("2026-01-20T10:00:00Z"));
        WalletFlow c = flow(3L, "SPLIT", Instant.parse("2026-01-05T10:00:00Z"));

        when(mapper.countByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), any())).thenReturn(4L);
        // SQL 已按 occurred_at DESC, flow_id DESC 返回当前页，服务层不再二次合并。
        when(mapper.selectByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), eq(0), eq(20), any()))
                .thenReturn(List.of(d, c));

        PageResult<WalletFlow> result = service.query(1L, null,
                LocalDate.parse("2025-11-01"), LocalDate.parse("2026-01-31"), 1, 20);

        assertThat(result.total()).isEqualTo(4L);
        assertThat(result.list()).extracting(WalletFlow::getFlowId).containsExactly(4L, 3L);
        verify(mapper).countByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), any());
        verify(mapper).selectByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), eq(0), eq(20), any());
    }

    @Test
    @DisplayName("UT-B07: 无日期查询默认近 12 个月热表")
    void ut_noDateQueriesTwelveHotTables() {
        List<String> tables = List.of(
                "wallet_flow_202502", "wallet_flow_202503", "wallet_flow_202504", "wallet_flow_202505",
                "wallet_flow_202506", "wallet_flow_202507", "wallet_flow_202508", "wallet_flow_202509",
                "wallet_flow_202510", "wallet_flow_202511", "wallet_flow_202512", "wallet_flow_202601");
        when(mapper.countByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), any())).thenReturn(0L);

        PageResult<WalletFlow> result = service.query(1L, null, null, null, 1, 20);

        assertThat(result.total()).isZero();
        assertThat(result.list()).isEmpty();
        verify(mapper).countByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), any());
        verify(mapper, times(0)).selectByAccountAndRangeTables(any(), anyLong(), any(), any(),
                anyInt(), anyInt(), any());
    }

    @Test
    @DisplayName("UT-B09: summary 聚合正确且返回类型无 balance 字段")
    void ut_summaryAggregatesWithoutBalance() {
        List<String> tables = List.of(
                "wallet_flow_202502", "wallet_flow_202503", "wallet_flow_202504", "wallet_flow_202505",
                "wallet_flow_202506", "wallet_flow_202507", "wallet_flow_202508", "wallet_flow_202509",
                "wallet_flow_202510", "wallet_flow_202511", "wallet_flow_202512", "wallet_flow_202601");
        when(mapper.aggregateByAccountAndRangeTables(eq(tables), eq(1L), any(), any()))
                .thenReturn(List.of(
                        aggregate("PAYROLL", "IN", 2L, "1200.00"),
                        aggregate("REFUND", "OUT", 1L, "50.00")));

        WalletSummary summary = service.summary(1L);

        assertThat(summary.totalIn()).isEqualTo("1200.00");
        assertThat(summary.totalOut()).isEqualTo("50.00");
        assertThat(summary.byType()).extracting(WalletSummary.TypeSummary::type)
                .containsExactly("PAYROLL", "REFUND");
        assertThat(summary.byType()).extracting(WalletSummary.TypeSummary::count)
                .containsExactly(2L, 1L);
        assertThat(summary.byType()).extracting(WalletSummary.TypeSummary::amount)
                .containsExactly("1200.00", "50.00");

        assertThat(WalletSummary.class.getRecordComponents())
                .extracting(RecordComponent::getName)
                .doesNotContain("balance");
        verify(mapper).aggregateByAccountAndRangeTables(eq(tables), eq(1L), any(), any());
    }

    @Test
    @DisplayName("pageSize 超 100 → 截断为 100")
    void ut_pageSizeCappedAtHundred() {
        when(mapper.countByAccountAndRangeTables(any(), eq(1L), any(), any(), any())).thenReturn(0L);

        PageResult<WalletFlow> result = service.query(1L, null, null, null, 1, 500);

        assertThat(result.page()).isEqualTo(1);
        assertThat(result.pageSize()).isEqualTo(100);
        verify(mapper).countByAccountAndRangeTables(any(), eq(1L), any(), any(), any());
    }

    @Test
    @DisplayName("page=Integer.MAX_VALUE：offset 超过总数时直接返回空页、不调用 select")
    void ut_pageBeyondTotalReturnsEmpty() {
        when(mapper.countByAccountAndRangeTables(any(), eq(1L), any(), any(), any())).thenReturn(4L);

        PageResult<WalletFlow> result = service.query(1L, null, null, null, Integer.MAX_VALUE, 100);

        assertThat(result.page()).isEqualTo(Integer.MAX_VALUE);
        assertThat(result.pageSize()).isEqualTo(100);
        assertThat(result.total()).isEqualTo(4L);
        assertThat(result.list()).isEmpty();
        verify(mapper).countByAccountAndRangeTables(any(), eq(1L), any(), any(), any());
        verify(mapper, times(0)).selectByAccountAndRangeTables(any(), anyLong(), any(), any(),
                anyInt(), anyInt(), any());
    }

    @Test
    @DisplayName("offset 大于 Integer.MAX_VALUE 时即使总数更大也不调用 select（防 int 截断）")
    void ut_offsetOverIntMaxStillReturnsEmpty() {
        // page=Integer.MAX_VALUE、pageSize=100 → offset=214748364600；总数再多 1 使
        // offset>=total 为 false，从而单独命中 offset > Integer.MAX_VALUE 分支。
        long total = 214_748_364_601L;
        when(mapper.countByAccountAndRangeTables(any(), eq(1L), any(), any(), any())).thenReturn(total);

        PageResult<WalletFlow> result = service.query(1L, null, null, null, Integer.MAX_VALUE, 100);

        assertThat(result.total()).isEqualTo(total);
        assertThat(result.list()).isEmpty();
        verify(mapper, times(0)).selectByAccountAndRangeTables(any(), anyLong(), any(), any(),
                anyInt(), anyInt(), any());
    }

    @Test
    @DisplayName("summary：聚合行 amountSum 为 null 时按 0 计入合计与类型汇总")
    void ut_summaryNullAmountSumTreatedAsZero() {
        when(mapper.aggregateByAccountAndRangeTables(any(), eq(1L), any(), any()))
                .thenReturn(List.of(
                        aggregate("OTHER", "IN", 1L, null),
                        aggregate("PAYROLL", "OUT", 2L, "20.00")));

        WalletSummary summary = service.summary(1L);

        assertThat(summary.totalIn()).isEqualTo("0");
        assertThat(summary.totalOut()).isEqualTo("20.00");
        assertThat(summary.byType()).extracting(WalletSummary.TypeSummary::type)
                .containsExactly("OTHER", "PAYROLL");
        assertThat(summary.byType()).extracting(WalletSummary.TypeSummary::count)
                .containsExactly(1L, 2L);
        assertThat(summary.byType()).extracting(WalletSummary.TypeSummary::amount)
                .containsExactly("0", "20.00");
    }

    @Test
    @DisplayName("type 下推：count 与 select 均携带 type，目标 type 行不受 LIMIT 前截断、total 一致")
    void ut_typePushedDownToCountAndSelect() {
        List<String> tables = List.of(
                "wallet_flow_202502", "wallet_flow_202503", "wallet_flow_202504", "wallet_flow_202505",
                "wallet_flow_202506", "wallet_flow_202507", "wallet_flow_202508", "wallet_flow_202509",
                "wallet_flow_202510", "wallet_flow_202511", "wallet_flow_202512", "wallet_flow_202601");
        when(mapper.countByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), eq("PAYROLL"))).thenReturn(24L);
        // 下推后由 SQL 先 WHERE type 再 LIMIT：目标 type 行即使不在原始表前 p*ps 内也能正确返回
        when(mapper.selectByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), eq(0), eq(20), eq("PAYROLL")))
                .thenReturn(List.of(
                        flow(9L, "PAYROLL", Instant.parse("2026-01-05T10:00:00Z")),
                        flow(10L, "PAYROLL", Instant.parse("2026-01-06T10:00:00Z"))));

        PageResult<WalletFlow> result = service.query(1L, "PAYROLL", null, null, 1, 20);

        assertThat(result.total()).isEqualTo(24L); // 12 热表 × 2
        assertThat(result.list()).extracting(WalletFlow::getType).containsOnly("PAYROLL");
        verify(mapper).countByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), eq("PAYROLL"));
        verify(mapper).selectByAccountAndRangeTables(eq(tables), eq(1L), any(), any(), eq(0), eq(20), eq("PAYROLL"));
    }

    @Test
    @DisplayName("type 枚举非法 → 1003")
    void ut_invalidTypeRejected() {
        assertThatThrownBy(() -> service.query(1L, "UNKNOWN", null, null, 1, 20))
                .isInstanceOfSatisfying(AccBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(1003));
    }

    private static WalletFlow flow(long id, String type, Instant occurredAt) {
        return flow(id, type, "IN", "10.00", occurredAt);
    }

    private static WalletFlow flow(long id, String type, String direction, String amount, Instant occurredAt) {
        WalletFlow flow = new WalletFlow();
        flow.setFlowId(id);
        flow.setAccountId(1L);
        flow.setType(type);
        flow.setDirection(direction);
        flow.setAmount(amount);
        flow.setOccurredAt(occurredAt);
        flow.setCreatedAt(occurredAt);
        return flow;
    }

    private static WalletFlowTypeAggregate aggregate(String type, String direction,
                                                     long count, String amountSum) {
        WalletFlowTypeAggregate aggregate = new WalletFlowTypeAggregate();
        aggregate.setType(type);
        aggregate.setDirection(direction);
        aggregate.setFlowCount(count);
        aggregate.setAmountSum(amountSum == null ? null : new BigDecimal(amountSum));
        return aggregate;
    }
}
