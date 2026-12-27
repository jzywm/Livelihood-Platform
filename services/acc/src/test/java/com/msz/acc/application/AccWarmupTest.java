package com.msz.acc.application;

import com.msz.acc.domain.service.ShardingRouter;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.WalletFlowMapper;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/**
 * 启动预热单测：验证只读预热覆盖的查询、占位参数与异常不阻断启动。
 */
class AccWarmupTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-12-20T02:00:00Z");
    private static final Clock CLOCK = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);
    private static final Instant FROM = Instant.parse("2026-01-01T00:00:00Z");
    private static final Instant TO = Instant.parse("2026-12-21T00:00:00Z");

    @Test
    void run预热门户与近12月及单月流水查询() {
        AccountMapper accountMapper = Mockito.mock(AccountMapper.class);
        WalletFlowMapper walletFlowMapper = Mockito.mock(WalletFlowMapper.class);
        ShardingRouter router = new ShardingRouter();
        List<String> hotTables = router.defaultTables(java.time.LocalDate.of(2026, 12, 20));
        List<String> singleMonth = List.of("wallet_flow_202612");

        new AccWarmup(accountMapper, walletFlowMapper, router, CLOCK).run();

        verify(accountMapper).selectByMobileHash("0".repeat(64));
        verify(accountMapper).selectById(0L);
        verify(walletFlowMapper).aggregateByAccountAndRangeTables(hotTables, 0L, FROM, TO);
        verify(walletFlowMapper).countByAccountAndRangeTables(hotTables, 0L, FROM, TO, null);
        verify(walletFlowMapper).selectByAccountAndRangeTables(hotTables, 0L, FROM, TO, 0, 20, null);
        verify(walletFlowMapper).countByAccountAndRangeTables(singleMonth, 0L, FROM, TO, null);
        verify(walletFlowMapper).selectByAccountAndRangeTables(singleMonth, 0L, FROM, TO, 0, 20, null);
    }

    @Test
    void 预热门户查询抛出异常时不阻断启动() {
        AccountMapper accountMapper = Mockito.mock(AccountMapper.class);
        WalletFlowMapper walletFlowMapper = Mockito.mock(WalletFlowMapper.class);
        ShardingRouter router = new ShardingRouter();
        doThrow(new RuntimeException("db temporarily unavailable"))
                .when(accountMapper).selectByMobileHash(any());

        assertDoesNotThrow(() -> new AccWarmup(accountMapper, walletFlowMapper, router, CLOCK).run());

        verify(accountMapper).selectByMobileHash("0".repeat(64));
        verify(accountMapper, never()).selectById(anyLong());
        verify(walletFlowMapper, never()).aggregateByAccountAndRangeTables(any(), anyLong(), any(), any());
        verify(walletFlowMapper, never()).countByAccountAndRangeTables(any(), anyLong(), any(), any(), any());
        verify(walletFlowMapper, never()).selectByAccountAndRangeTables(
                any(), anyLong(), any(), any(), anyInt(), anyInt(), any());
    }

    @Test
    void 预热聚合查询抛出异常时不阻断启动() {
        AccountMapper accountMapper = Mockito.mock(AccountMapper.class);
        WalletFlowMapper walletFlowMapper = Mockito.mock(WalletFlowMapper.class);
        ShardingRouter router = new ShardingRouter();
        doThrow(new RuntimeException("query failed"))
                .when(walletFlowMapper).aggregateByAccountAndRangeTables(any(), eq(0L), any(), any());

        assertDoesNotThrow(() -> new AccWarmup(accountMapper, walletFlowMapper, router, CLOCK).run());

        verify(walletFlowMapper, never()).countByAccountAndRangeTables(any(), anyLong(), any(), any(), isNull());
        verify(walletFlowMapper, never()).selectByAccountAndRangeTables(
                any(), anyLong(), any(), any(), anyInt(), anyInt(), any());
    }
}
