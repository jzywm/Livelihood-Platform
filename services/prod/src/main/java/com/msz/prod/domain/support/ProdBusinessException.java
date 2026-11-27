package com.msz.prod.domain.support;

/**
 * PROD 领域业务异常：携带平台统一业务码，由 {@code controller/GlobalExceptionHandler}
 * 翻译成「HTTP 状态 + 业务码」双轨响应（design D14 的唯一错误出口）。
 *
 * <p><b>为什么在 domain</b>：状态机（{@link com.msz.prod.domain.ItemStatusMachine}）是 3007 的
 * 唯一抛出点，而 {@code domain} 不得 import {@code application}/{@code controller}（G-06）；
 * 异常类型下沉到领域层后，application 用例与 domain 规则可以共用同一个异常，不必各自造一套。
 * 与 {@code application/support/ReadFailureException} 的分工：后者只服务读路径的前置判定
 * （既有交付物，不动），写路径的状态机/校验失败一律走本类。</p>
 *
 * <p>码值只取 {@code com.msz.common.api.ErrorCode} 常量，本类不自造码值。</p>
 */
public final class ProdBusinessException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final int code;

    /**
     * @param code    平台业务码（{@code ErrorCode} 常量）
     * @param message 日志/排查用说明（响应体 {@code message} 仍取 {@code ErrorCode.message(int)}）
     */
    public ProdBusinessException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 平台业务码。 */
    public int code() {
        return code;
    }
}