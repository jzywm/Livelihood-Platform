package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.repository.SeckillActivityMapper;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 60s 状态校准任务的<b>防御分支</b>（{@link SeckillStatusCalibrationTask}）。
 *
 * <p>{@code SeckillDeriveTest} 覆盖「有漂移 → 条件回写」的主路径，本类补三处只有真实运行才会遇到的时刻：</p>
 * <ul>
 *   <li>定时入口 {@code calibrateStatus()} 必须用注入时钟（不是 {@code Instant.now()}），否则边界断言不可复现；</li>
 *   <li>扫描到的行在两轮之间已被别的实例校准（派生值等于库内值）⇒ 跳过、不重复写；</li>
 *   <li>DB 异常 ⇒ 记 ERROR 后返回 0，<b>不打断定时线程</b>（状态列最多继续漂移 60s，读路径仍按派生值输出）。</li>
 * </ul>
 *
 * <p>不连数据库：会话工厂 / Mapper 用 Mockito 替身，只断言调用形态与返回值。</p>
 */
class SeckillCalibrationGuardTest {

    private static final Instant NOW = Instant.parse("2026-11-11T00:30:00Z");

    private SqlSessionFactory sessionFactory;

    private SqlSession session;

    private SeckillActivityMapper mapper;

    private SeckillClock clock;

    private SeckillStatusCalibrationTask task;

    @BeforeEach
    void setUp() {
        sessionFactory = mock(SqlSessionFactory.class);
        session = mock(SqlSession.class);
        mapper = mock(SeckillActivityMapper.class);
        clock = mock(SeckillClock.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(SeckillActivityMapper.class)).thenReturn(mapper);
        when(clock.now()).thenReturn(NOW);
        task = new SeckillStatusCalibrationTask(sessionFactory, clock);
    }

    @Test
    @DisplayName("定时入口 calibrateStatus()：用注入时钟扫描，而不是隐式 Instant.now()")
    void scheduledEntryUsesInjectedClock() {
        when(mapper.selectStatusDrifted(NOW, SeckillStatusCalibrationTask.BATCH_LIMIT))
                .thenReturn(List.of());

        task.calibrateStatus();

        verify(mapper).selectStatusDrifted(NOW, SeckillStatusCalibrationTask.BATCH_LIMIT);
        verify(session).commit();
    }

    @Test
    @DisplayName("扫描行已被他实例校准：派生值等于库内值时跳过回写（条件更新幂等）")
    void alreadyCalibratedRowIsSkipped() {
        SeckillActivityEntity alreadyCurrent = row("act_same", "ONGOING",
                NOW.minusSeconds(60), NOW.plusSeconds(60));
        when(mapper.selectStatusDrifted(NOW, SeckillStatusCalibrationTask.BATCH_LIMIT))
                .thenReturn(List.of(alreadyCurrent));

        int updated = task.calibrate(NOW);

        assertThat(updated).isZero();
        verify(mapper, never()).updateStatus(anyString(), anyString(), anyString(), any());
        verify(session).commit();
    }

    @Test
    @DisplayName("DB 异常：返回 0 且不上抛（下一轮继续，读路径不受影响）")
    void databaseFailureDoesNotBreakTheScheduledThread() {
        when(mapper.selectStatusDrifted(NOW, SeckillStatusCalibrationTask.BATCH_LIMIT))
                .thenThrow(new IllegalStateException("数据库连接中断（测试替身）"));

        assertThat(task.calibrate(NOW))
                .as("校准失败返回 0，由下一轮重试").isZero();
        verify(session, never()).commit();
    }

    private static SeckillActivityEntity row(String actId, String status, Instant startAt, Instant endAt) {
        SeckillActivityEntity row = new SeckillActivityEntity();
        row.setActivityId(actId);
        row.setItemId("item_9001");
        row.setStatus(status);
        row.setStartAt(startAt);
        row.setEndAt(endAt);
        row.setCreatedAt(startAt);
        row.setUpdatedAt(startAt);
        return row;
    }
}