package com.msz.profile.application.profile;

import com.msz.profile.domain.model.HabitFailureReason;
import com.msz.profile.domain.model.HabitRecomputeMode;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 习惯重算的<b>失败指标</b>（R2：AICORE 超时 / 5xx / 响应不可解析时记失败，不阻塞画像读写）。
 *
 * <p><b>为什么是「计数 + 固定字段 WARN」而不是 Micrometer</b>：本服务当前没有 actuator / 指标依赖
 * （{@code services/profile/pom.xml}），为一条批任务链路引入指标栈属超范围。仓内既有口径是
 * 「结构化日志 + 可被测试断言的内置计数器」（{@code _common} 的 {@code IdGenMetrics} 同一取向），
 * 本类照此实现：</p>
 * <ul>
 *   <li>计数：按 {@link HabitFailureReason} 分组，测试与运维都能读到（{@link #failures}）；</li>
 *   <li>日志：一条 WARN，字段固定为 {@code accountId / mode / reason / detail}，
 *       <b>不含</b> Token、真实地址、账号以外敏感信息。</li>
 * </ul>
 *
 * <p><b>失败不改数据</b>：本类只计数与记日志，不碰 {@code profile_habit} / {@code profile_habit_factor}
 * ——「保留上一版结论」的保证在 {@link HabitRecomputeService}：失败分支不进入写事务。</p>
 */
public class HabitRecomputeMetrics {

    private static final Logger log = LoggerFactory.getLogger(HabitRecomputeMetrics.class);

    private final Map<HabitFailureReason, AtomicLong> failures = new ConcurrentHashMap<>();

    /**
     * 记一次失败（计数 + WARN 日志）。
     *
     * @param reason    失败原因分类（{@code TIMEOUT} / {@code UNAVAILABLE} / {@code INVALID_RESPONSE}）
     * @param accountId 账户 ID（唯一允许出现在日志里的用户标识）
     * @param mode      本次模式
     * @param detail    失败说明（不含敏感值；可空）
     */
    public void failed(HabitFailureReason reason, long accountId, HabitRecomputeMode mode, String detail) {
        HabitFailureReason actual = reason == null ? HabitFailureReason.UNAVAILABLE : reason;
        failures.computeIfAbsent(actual, key -> new AtomicLong()).incrementAndGet();
        log.warn("习惯重算失败,保留上一版结论 [accountId={} mode={} reason={} detail={}]",
                accountId, mode == null ? null : mode.code(), actual.name(), detail);
    }

    /**
     * 某一原因分类的累计失败次数。
     *
     * @param reason 失败原因分类
     * @return 次数（从未失败为 0）
     */
    public long failures(HabitFailureReason reason) {
        AtomicLong counter = failures.get(reason);
        return counter == null ? 0L : counter.get();
    }

    /** 全部原因分类的累计失败次数（三个分类求和）。 */
    public long totalFailures() {
        long total = 0L;
        for (HabitFailureReason reason : HabitFailureReason.values()) {
            total += failures(reason);
        }
        return total;
    }
}