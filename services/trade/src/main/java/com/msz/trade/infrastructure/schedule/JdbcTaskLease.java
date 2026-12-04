package com.msz.trade.infrastructure.schedule;

import com.msz.trade.application.schedule.TaskLease;
import com.msz.trade.repository.ScheduledTaskLeaseDao;
import java.time.Duration;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * {@link TaskLease} 的数据库实现（design D4；父裁决 G5）。
 *
 * <p><b>抢租约三步（不含任何「靠 affectedRows 反推成败」的分支）</b>：</p>
 * <ol>
 *   <li><b>条件更新</b>：{@code UPDATE ... SET holder = 自己 WHERE task_name = ? AND
 *       (expires_at <= NOW(3) OR holder = 自己)} —— 只有「租约已过期」或「持有者是自己」才覆盖，
 *       过期接管因此显式写在 SQL 里；</li>
 *   <li><b>行不存在则插入</b>：只有「连行都没有」时才 INSERT（主键冲突 = 别人刚抢到，忽略）；</li>
 *   <li><b>回读判定</b>：{@code SELECT COUNT(*) ... WHERE task_name = ? AND holder = 自己
 *       AND expires_at > NOW(3)} —— 「行存在且持有者是自己且未过期」是<b>唯一</b>的「抢到」判据。</li>
 * </ol>
 *
 * <p>为什么第 3 步不能省（父裁决 G5）：{@code INSERT ... ON DUPLICATE KEY UPDATE} 的 affectedRows
 * 在 MySQL 里有 0 / 1 / 2 三态（新插入 1、真更新 2、值未变 0），用它推「抢到没」在
 * 「自己持有且未过期」这类分支上会把「没变化」误判成「没抢到」。回读是显式、可读、可测的判据。</p>
 *
 * <p><b>时间只取库钟 {@code NOW(3)}</b>：多副本 JVM 时钟互有偏差，租约是跨进程互斥，必须由同一时钟
 * 判定；本类只把「租约时长」这一个相对量传给 SQL。</p>
 *
 * <p><b>释放失败不抛</b>：{@link #release} 的调用点在调度方法的 {@code finally} 里，释放失败若抛出
 * 会盖掉真正的业务异常；租约挂了最多等到过期被下一轮接管，故只记 WARN。</p>
 */
public final class JdbcTaskLease implements TaskLease {

    /** 租约时长下限：1 秒（配成 0/负数会让租约「抢到即过期」，等于没有互斥）。 */
    static final long MIN_TTL_MICROS = 1_000_000L;

    private static final Logger log = LoggerFactory.getLogger(JdbcTaskLease.class);

    private final ScheduledTaskLeaseDao leaseDao;

    /**
     * @param leaseDao {@code scheduled_task_lease} 的 DAO（一方法一条 SQL）
     */
    public JdbcTaskLease(ScheduledTaskLeaseDao leaseDao) {
        this.leaseDao = Objects.requireNonNull(leaseDao, "leaseDao");
    }

    @Override
    public boolean tryAcquire(String taskName, String holder, Duration ttl) {
        String task = requireText(taskName, "taskName");
        String owner = requireText(holder, "holder");
        long micros = leaseMicros(ttl);

        // 1) 条件更新：过期租约或自持租约才覆盖（过期接管在 SQL 里显式表达）
        leaseDao.takeOver(task, owner, micros);
        // 2) 连行都没有时插入；主键冲突由 DAO 吞掉并按「别人刚抢到」处理
        if (!leaseDao.exists(task)) {
            leaseDao.insertIfAbsent(task, owner, micros);
        }
        // 3) 回读判定：行存在 && holder = 自己 && expires_at > NOW(3)
        boolean held = leaseDao.heldBy(task, owner);
        if (held) {
            log.debug("调度任务租约已持有 task={} holder={} ttlMicros={}", task, owner, micros);
        } else {
            log.info("调度任务租约未抢到（其他实例持有且未过期），本轮跳过 task={} holder={}", task, owner);
        }
        return held;
    }

    @Override
    public void release(String taskName, String holder) {
        String task = requireText(taskName, "taskName");
        String owner = requireText(holder, "holder");
        try {
            int rows = leaseDao.release(task, owner);
            log.debug("调度任务租约已释放 task={} holder={} rows={}", task, owner, rows);
        } catch (RuntimeException e) {
            log.warn("释放调度任务租约失败（租约将在 TTL 到期后被接管，不影响本轮结果）task={} holder={} cause={}",
                    task, owner, e.toString());
        }
    }

    /**
     * 租约时长换算成微秒（与 {@code NOW(3)} 的毫秒精度对齐；下限 {@value #MIN_TTL_MICROS} 微秒）。
     *
     * @param ttl 租约时长（可为 {@code null}/非正，一律取下限而不是抛异常——调度不该因配置抖动停摆）
     * @return 微秒数
     */
    static long leaseMicros(Duration ttl) {
        if (ttl == null || ttl.isNegative() || ttl.isZero()) {
            return MIN_TTL_MICROS;
        }
        long micros = ttl.toMillis() * 1_000L;
        return Math.max(micros, MIN_TTL_MICROS);
    }

    private static String requireText(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException(field + " must not be blank");
        }
        return value.trim();
    }
}