package com.msz.acc.application;

import com.msz.acc.domain.service.ShardingRouter;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.WalletFlowMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

/**
 * ACC 启动期只读预热（W131 冷启动修复）。
 *
 * <p>冷启动首调慢的可复现部分是首次 MyBatis/JDBC/数据库首次查询准备（登录首查约 87–115ms，
 * 摘要聚合首次约 62–74ms，流水计数首次约 14–18ms，暖机后分别降到约 12–29ms、13–27ms、7–12ms）。
 * 本类在容器启动阶段（Web 服务开始接受请求之前）以只读查询走一遍这些 Mapper，
 * 把一次性初始化成本前移；不写库、不读写业务数据（accountId 固定为 0，手机号哈希为占位常量），
 * 不记录任何账号/手机号/密钥。</p>
 *
 * <p>预热失败只记 WARN，不阻断启动：预热是性能优化，不是业务前置条件；真正的连接/迁移故障
 * 仍由 Flyway 与请求路径按原有口径暴露。</p>
 */
public final class AccWarmup {

    private static final Logger log = LoggerFactory.getLogger(AccWarmup.class);

    /** 占位手机号哈希（64 位 0），仅用于触发一次索引等值查询，不指向任何真实账户。 */
    private static final String WARMUP_MOBILE_HASH = "0".repeat(64);

    /** 预热查询使用的占位账号 ID，不命中任何真实账户。 */
    private static final long WARMUP_ACCOUNT_ID = 0L;

    /** 预热分页查询的页大小，与接口默认值一致。 */
    private static final int WARMUP_PAGE_SIZE = 20;

    private final AccountMapper accountMapper;
    private final WalletFlowMapper walletFlowMapper;
    private final ShardingRouter shardingRouter;
    private final Clock clock;

    public AccWarmup(AccountMapper accountMapper, WalletFlowMapper walletFlowMapper,
                     ShardingRouter shardingRouter, Clock clock) {
        this.accountMapper = accountMapper;
        this.walletFlowMapper = walletFlowMapper;
        this.shardingRouter = shardingRouter;
        this.clock = clock;
    }

    /** 执行只读预热；任何异常都吞掉并记 WARN，保证不阻断启动。 */
    public void run() {
        long startNanos = System.nanoTime();
        try {
            // 1) 账户查询：登录按 mobile_hash 查询、/acc/me 按 account_id 查询。
            accountMapper.selectByMobileHash(WARMUP_MOBILE_HASH);
            accountMapper.selectById(WARMUP_ACCOUNT_ID);

            // 2) 钱包汇总与流水查询：覆盖无日期（12 张热表）与单月表两种查询形态，
            //    与 WalletFlowQueryService 使用同一套表路由与时间范围口径。
            LocalDate today = LocalDate.now(clock);
            List<String> hotTables = shardingRouter.defaultTables(today);
            Instant from = today.minusMonths(ShardingRouter.DEFAULT_HOT_MONTHS - 1L)
                    .withDayOfMonth(1).atStartOfDay(ZoneOffset.UTC).toInstant();
            Instant to = today.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();

            walletFlowMapper.aggregateByAccountAndRangeTables(
                    hotTables, WARMUP_ACCOUNT_ID, from, to);
            walletFlowMapper.countByAccountAndRangeTables(
                    hotTables, WARMUP_ACCOUNT_ID, from, to, null);
            walletFlowMapper.selectByAccountAndRangeTables(
                    hotTables, WARMUP_ACCOUNT_ID, from, to, 0, WARMUP_PAGE_SIZE, null);

            // 带起止日期的查询会落到单个月表（bench 首个 flows 调用即为单月表形态）。
            List<String> singleMonth = List.of(shardingRouter.table(today.atStartOfDay(ZoneOffset.UTC).toInstant()));
            walletFlowMapper.countByAccountAndRangeTables(
                    singleMonth, WARMUP_ACCOUNT_ID, from, to, null);
            walletFlowMapper.selectByAccountAndRangeTables(
                    singleMonth, WARMUP_ACCOUNT_ID, from, to, 0, WARMUP_PAGE_SIZE, null);

            log.info("ACC 启动预热完成: 账户查询 2 次、钱包汇总 1 次、流水查询 4 次, elapsedMs={}",
                    Math.round((System.nanoTime() - startNanos) / 1_000_000.0));
        } catch (RuntimeException e) {
            log.warn("ACC 启动预热失败（不阻断启动，首次请求可能仍承担初始化成本）", e);
        }
    }
}
