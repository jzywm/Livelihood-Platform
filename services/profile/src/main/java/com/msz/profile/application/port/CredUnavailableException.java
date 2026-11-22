package com.msz.profile.application.port;

/**
 * CRED 依赖不可用（连接失败 / 超时 / 5xx / 响应不合法）。
 *
 * <p><b>与「未知商户」区分</b>：CRED 的 404（{@code 3006} 对象不存在）由端口以
 * {@code Optional.empty()} 表达，应用层映射为 {@code 404 + 3006}；本异常表达的是「CRED 调不通」，
 * 应用层映射为平台依赖段错误码 {@code 5002}（{@code DEPENDENCY_TIMEOUT}，HTTP 500），
 * <b>不降级为 404、也不静默伪造分数</b>（design D7 + 联调口径 C-10：超时按 5002 判失败）。</p>
 *
 * <p>落 {@code application/port}（而不是 {@code infrastructure/client}）：应用层要按端口契约处理它，
 * 且 07 号 G-05 禁止 application import infrastructure。纯 Java 异常，无 Spring 依赖。</p>
 */
public class CredUnavailableException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    /**
     * @param message 面向日志的中文说明（不含 Token / 真实地址等敏感值）
     */
    public CredUnavailableException(String message) {
        super(message);
    }

    /**
     * @param message 面向日志的中文说明（不含敏感值）
     * @param cause   底层异常（只进日志，不外泄）
     */
    public CredUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}