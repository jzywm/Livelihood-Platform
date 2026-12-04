package com.msz.trade.testsupport;

import com.msz.trade.application.schedule.TaskLease;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 调度租约的内存替身（任务 5.1 的「两实例并发只有一个抢到」单测）。
 *
 * <p><b>模拟什么</b>：{@code scheduled_task_lease} 的<b>互斥语义</b>——同一 {@code taskName} 同一时刻
 * 只允许一个 holder；holder 是自己的重复调用视为续租（返回 {@code true}）。
 * 方法都是 {@code synchronized}，等价于数据库行锁：「先读后写」在替身内部不可能交错。</p>
 *
 * <p><b>不模拟什么</b>：过期时间（用例不依赖 TTL 推进；过期接管的真库语义由
 * {@code ScheduledTaskLeaseMysqlTest} 用 MySQL 的 {@code NOW(3)} 验证）。
 * 因此本替身证明的是「调度骨架把租约当闸门用」这件事，<b>不</b>证明 SQL 层的抢租约正确性。</p>
 */
public final class InMemoryTaskLease implements TaskLease {

    /** taskName → 当前 holder（无键 = 无人持有）。 */
    private final Map<String, String> holders = new HashMap<>();

    private final List<String> releases = new ArrayList<>();

    private int acquireAttempts;

    private int acquireSuccesses;

    /** 最近一次 {@link #tryAcquire} 收到的 TTL（断言调度方真的把配置传下来）。 */
    private Duration lastTtl;

    @Override
    public synchronized boolean tryAcquire(String taskName, String holder, Duration ttl) {
        acquireAttempts++;
        lastTtl = ttl;
        String current = holders.get(taskName);
        if (current == null || current.equals(holder)) {
            holders.put(taskName, holder);
            acquireSuccesses++;
            return true;
        }
        return false;
    }

    @Override
    public synchronized void release(String taskName, String holder) {
        releases.add(taskName + "@" + holder);
        holders.remove(taskName, holder);
    }

    /** 当前持有者；无人持有返回 {@code null}。 */
    public synchronized String holderOf(String taskName) {
        return holders.get(taskName);
    }

    /** 当前是否无人持有（「跑完释放」的断言）。 */
    public synchronized boolean isFree(String taskName) {
        return !holders.containsKey(taskName);
    }

    /** 抢租约被调用次数（并发用例里应等于实例数）。 */
    public synchronized int acquireAttempts() {
        return acquireAttempts;
    }

    /** 抢租约成功次数（并发用例里应等于 1）。 */
    public synchronized int acquireSuccesses() {
        return acquireSuccesses;
    }

    /** 释放次数（每个成功的实例各一次）。 */
    public synchronized int releaseCount() {
        return releases.size();
    }

    /** 释放记录（{@code task@holder}，按调用顺序）。 */
    public synchronized List<String> releases() {
        return List.copyOf(releases);
    }

    /** 最近一次收到的 TTL。 */
    public synchronized Duration lastTtl() {
        return lastTtl;
    }
}