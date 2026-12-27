package com.msz.gateway.perf;

/**
 * 压测轮次只读视图（design D4：网关只读查询 perf 库）。
 *
 * <p>字段语义与 PRD 34 §9.1 的 {@code perf_run} 一致；时间字段以 ISO-8601 字符串输出，
 * 避免 WebFlux 序列化器对时区类型产生歧义。</p>
 */
public record PerfRunView(
        String runId,
        String scenarioName,
        String startedAt,
        String endedAt,
        Integer concurrency,
        Integer durationSeconds,
        String targetEnv,
        String conclusion) {
}
