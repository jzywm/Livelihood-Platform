package com.msz.prod.application.seckill;

import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.repository.SeckillActivityMapper;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 活动状态列的 60s 校准任务（任务 11.1）。
 *
 * <p><b>为什么还需要库内状态列</b>：状态判定只认 {@code now} 与 {@code start_at}/{@code end_at}
 * （{@link SeckillStatusDeriver}），但列表的筛选与排序走 {@code idx_status_start(status, start_at)}
 * ——索引不能按表达式建，故 {@code status} 列必须与派生结果一致。本任务每 60s 用<b>同一个</b>
 * 派生函数扫描并回写漂移行，业务判定与库内留痕因此不会出现两套口径。</p>
 *
 * <p><b>条件回写</b>：{@code updateStatus} 带 {@code status = expected}，只改扫描到的那一版；
 * 期间被别的实例改过就影响 0 行（幂等，不需要锁）。</p>
 *
 * <p><b>失败处理</b>：一次校准失败只记 ERROR 并返回 0，不打断定时线程——状态列最多继续漂移 60s，
 * 而读路径本来就用派生状态输出（列表不会因此报错）。</p>
 */
@Component
public class SeckillStatusCalibrationTask {

    private static final Logger log = LoggerFactory.getLogger(SeckillStatusCalibrationTask.class);

    /** 校准周期：60s（任务 11.1 定档）。 */
    public static final long FIXED_DELAY_MS = 60_000L;

    /** 单批扫描上限（60s 内到点的活动远小于此值；超出部分下一轮继续）。 */
    public static final int BATCH_LIMIT = 200;

    private final SqlSessionFactory sessionFactory;

    private final SeckillClock clock;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂
     * @param clock          派生状态用的当前时刻
     */
    public SeckillStatusCalibrationTask(SqlSessionFactory sessionFactory, SeckillClock clock) {
        this.sessionFactory = sessionFactory;
        this.clock = clock;
    }

    /** 定时入口（启动后先等一个周期，避免与应用启动争 DB）。 */
    @Scheduled(fixedDelay = FIXED_DELAY_MS, initialDelay = FIXED_DELAY_MS)
    public void calibrateStatus() {
        calibrate(clock.now());
    }

    /**
     * 按给定时刻校准（测试直接调用，不需要等 60s）。
     *
     * @param now 当前时刻（派生状态的唯一输入）
     * @return 实际回写的行数（{@code 0} 表示无漂移或本轮失败）
     */
    public int calibrate(Instant now) {
        try (SqlSession session = sessionFactory.openSession()) {
            SeckillActivityMapper mapper = session.getMapper(SeckillActivityMapper.class);
            List<SeckillActivityEntity> drifted = mapper.selectStatusDrifted(now, BATCH_LIMIT);
            int updated = 0;
            for (SeckillActivityEntity row : drifted) {
                String target = SeckillStatusDeriver.derive(row.getStartAt(), row.getEndAt(), now);
                if (target.equals(row.getStatus())) {
                    continue;
                }
                updated += mapper.updateStatus(row.getActivityId(), row.getStatus(), target, now);
                log.info("秒杀活动状态校准 actId={} {} -> {}",
                        row.getActivityId(), row.getStatus(), target);
            }
            session.commit();
            if (updated > 0) {
                log.info("秒杀活动状态校准完成：回写 {} 行", updated);
            }
            return updated;
        } catch (RuntimeException e) {
            log.error("秒杀活动状态校准失败（下一轮继续，读路径仍按派生状态输出）", e);
            return 0;
        }
    }
}