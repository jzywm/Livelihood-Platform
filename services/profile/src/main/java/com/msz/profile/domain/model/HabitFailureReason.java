package com.msz.profile.domain.model;

/**
 * 习惯重算失败的原因分类（失败指标按它分组；日志里也只出现这三个稳定码）。
 *
 * <p>AICORE 的契约错误码（{@code services/aicore/docs/openapi.yaml} 的 {@code /aicore/habit/summarize}）
 * 映射到本枚举的口径：</p>
 * <ul>
 *   <li>{@code 504}（依赖超时 / 熔断，{@code 5002}）、客户端读超时 → {@link #TIMEOUT}；</li>
 *   <li>{@code 500} / {@code 503} / 连接失败 → {@link #UNAVAILABLE}；</li>
 *   <li>{@code 400} / {@code 422} / {@code 401} / {@code 429} / 信封不合法 / 字段越界 →
 *       {@link #INVALID_RESPONSE}（对 PROFILE 而言都是「这次算不出来」，处置相同：保留上一版）。</li>
 * </ul>
 *
 * <p>纯 Java 枚举，无 Spring 依赖。</p>
 */
public enum HabitFailureReason {

    /** AICORE 超时或熔断（契约 504 / 客户端读超时）。 */
    TIMEOUT,

    /** AICORE 不可达或 5xx。 */
    UNAVAILABLE,

    /** 响应不可解析 / 字段不满足契约（含 4xx 拒绝）。 */
    INVALID_RESPONSE
}