package com.msz.profile.application.port;

import com.msz.profile.domain.model.HabitFailureReason;

/**
 * AICORE 习惯计算依赖不可用（超时 / 不可达 / 5xx / 响应不可解析或字段不满足契约）。
 *
 * <p><b>为什么不映射成业务错误码</b>：习惯重算不是前端同步请求，失败的正确处置是
 * <b>保留上一版结论 + 记失败指标</b>，把失败抛给用户会变成「画像读写被阻塞」，与 spec
 * 「计算失败保留上一版结论，不阻塞画像读写」相反。因此本异常只带<b>失败原因分类</b>（供指标分组），
 * 不携带 HTTP 状态、也不对外输出。</p>
 *
 * <p><b>不含敏感信息</b>：{@code message} 只写「哪个依赖、什么原因」，不含 Token / 真实地址 / 账号明文；
 * 账号由调用方在日志里以 {@code accountId} 字段单独记录。</p>
 *
 * <p>落 {@code application/port}（而不是 {@code infrastructure/client}）：应用层要按端口契约处理它，
 * 且 07 号 G-05 禁止 application import infrastructure。纯 Java 异常，无 Spring 依赖。</p>
 */
public class AicoreUnavailableException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final HabitFailureReason reason;

    /**
     * @param reason  失败原因分类（指标维度）
     * @param message 面向日志的中文说明（不含敏感值）
     */
    public AicoreUnavailableException(HabitFailureReason reason, String message) {
        super(message);
        this.reason = reason;
    }

    /**
     * @param reason  失败原因分类（指标维度）
     * @param message 面向日志的中文说明（不含敏感值）
     * @param cause   底层异常（只进日志，不外泄）
     */
    public AicoreUnavailableException(HabitFailureReason reason, String message, Throwable cause) {
        super(message, cause);
        this.reason = reason;
    }

    /** 失败原因分类（{@code TIMEOUT} / {@code UNAVAILABLE} / {@code INVALID_RESPONSE}）。 */
    public HabitFailureReason reason() {
        return reason;
    }
}