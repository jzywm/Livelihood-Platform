package com.msz.acc.application;

import com.msz.acc.pojo.entity.WalletFlow;
import com.msz.acc.pojo.bo.WalletFlowTypeAggregate;
import com.msz.acc.domain.service.ShardingRouter;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.WalletFlowMapper;
import com.msz.common.api.ApiConventions;
import com.msz.common.api.PageResult;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.msz.acc.pojo.bo.WalletSummary;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 钱包流水查询服务（4.3）：跨月逐表分页合并排序、无日期默认 12 月热表、summary 聚合（无余额字段）。
 */
public final class WalletFlowQueryService {

    /** 分段耗时诊断日志（DEBUG，仅排障时开启；不记录账号/金额）。 */
    private static final Logger DIAG = LoggerFactory.getLogger("com.msz.acc.diag");

    private static final Set<String> FLOW_TYPES = Set.of("PAYROLL", "SERVICE_FEE", "SPLIT", "REFUND", "OTHER");

    private final WalletFlowMapper walletFlowMapper;
    private final ShardingRouter shardingRouter;
    private final Clock clock;

    public WalletFlowQueryService(WalletFlowMapper walletFlowMapper, ShardingRouter shardingRouter, Clock clock) {
        this.walletFlowMapper = walletFlowMapper;
        this.shardingRouter = shardingRouter;
        this.clock = clock;
    }

    public PageResult<WalletFlow> query(long accountId, String type, LocalDate from, LocalDate to,
                                        int page, int pageSize) {
        long t0 = System.nanoTime();
        int p = page < 1 ? ApiConventions.DEFAULT_PAGE : page;
        int ps = pageSize > ApiConventions.MAX_PAGE_SIZE ? ApiConventions.MAX_PAGE_SIZE
                : (pageSize < 1 ? ApiConventions.DEFAULT_PAGE_SIZE : pageSize);
        String typeFilter = normalizeType(type);

        Range range = resolveRange(from, to);
        // 查询下推到一次跨月表 UNION ALL：总数与分页各一次 SQL，避免逐月表 count + select 的 N+ 往返。
        long total = walletFlowMapper.countByAccountAndRangeTables(
                range.tables(), accountId, range.fromInstant(), range.toInstant(), typeFilter);
        long t1 = System.nanoTime();
        long offset = ((long) p - 1L) * ps;
        List<WalletFlow> rows = offset >= total || offset > Integer.MAX_VALUE ? List.of()
                : walletFlowMapper.selectByAccountAndRangeTables(
                        range.tables(), accountId, range.fromInstant(), range.toInstant(),
                        (int) offset, ps, typeFilter);
        long t2 = System.nanoTime();
        DIAG.debug("wallet.flows.timing tables={} countMs={} selectMs={} rows={} totalMs={}",
                range.tables().size(), round3((t1 - t0) / 1_000_000.0), round3((t2 - t1) / 1_000_000.0),
                rows.size(), round3((t2 - t0) / 1_000_000.0));
        return new PageResult<>(rows, total, p, ps);
    }

    public WalletSummary summary(long accountId) {
        long t0 = System.nanoTime();
        LocalDate today = LocalDate.now(clock);
        List<String> tables = shardingRouter.defaultTables(today);
        Instant fromInstant = today.minusMonths(ShardingRouter.DEFAULT_HOT_MONTHS - 1L)
                .withDayOfMonth(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant toInstant = today.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();

        // 一次 UNION ALL 在库内按 type+direction 聚合，避免把近 12 月全部流水读入 JVM 再累加。
        List<WalletFlowTypeAggregate> aggregates = walletFlowMapper.aggregateByAccountAndRangeTables(
                tables, accountId, fromInstant, toInstant);
        long t1 = System.nanoTime();
        BigDecimal totalIn = BigDecimal.ZERO;
        BigDecimal totalOut = BigDecimal.ZERO;
        Map<String, TypeAccumulator> byType = new LinkedHashMap<>();
        for (WalletFlowTypeAggregate aggregate : aggregates) {
            BigDecimal amount = aggregate.getAmountSum() == null ? BigDecimal.ZERO : aggregate.getAmountSum();
            if ("IN".equals(aggregate.getDirection())) {
                totalIn = totalIn.add(amount);
            } else if ("OUT".equals(aggregate.getDirection())) {
                totalOut = totalOut.add(amount);
            }
            TypeAccumulator accumulator = byType.computeIfAbsent(
                    aggregate.getType(), TypeAccumulator::new);
            accumulator.add(amount, aggregate.getFlowCount());
        }
        List<WalletSummary.TypeSummary> typeSummaries = byType.values().stream()
                .map(a -> new WalletSummary.TypeSummary(a.type, a.count, a.amount.toPlainString()))
                .toList();
        WalletSummary summary = new WalletSummary(totalIn.toPlainString(), totalOut.toPlainString(), typeSummaries);
        DIAG.debug("wallet.summary.timing tables={} aggregateMs={} totalMs={}",
                tables.size(), round3((t1 - t0) / 1_000_000.0),
                round3((System.nanoTime() - t0) / 1_000_000.0));
        return summary;
    }

    private static double round3(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    private Range resolveRange(LocalDate from, LocalDate to) {
        if (from != null && to != null) {
            List<String> tables = shardingRouter.tables(from, to);
            Instant fromInstant = from.atStartOfDay(ZoneOffset.UTC).toInstant();
            Instant toInstant = to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
            return new Range(tables, fromInstant, toInstant);
        }
        LocalDate today = LocalDate.now(clock);
        List<String> tables = shardingRouter.defaultTables(today);
        Instant fromInstant = today.minusMonths(ShardingRouter.DEFAULT_HOT_MONTHS - 1L)
                .withDayOfMonth(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant toInstant = today.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        return new Range(tables, fromInstant, toInstant);
    }

    private static String normalizeType(String type) {
        if (type == null || type.isEmpty()) {
            return null;
        }
        if (!FLOW_TYPES.contains(type)) {
            throw new AccBusinessException(1003, "流水类型非法");
        }
        return type;
    }

    private record Range(List<String> tables, Instant fromInstant, Instant toInstant) {
    }

    private static final class TypeAccumulator {
        private final String type;
        private long count;
        private BigDecimal amount = BigDecimal.ZERO;

        private TypeAccumulator(String type) {
            this.type = type;
        }

        private void add(BigDecimal value, long flowCount) {
            count += flowCount;
            amount = amount.add(value);
        }
    }
}
