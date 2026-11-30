package com.msz.trade.domain.support;

/**
 * TRADE 领域业务异常：携带平台统一业务码，由 {@code controller/GlobalExceptionHandler}
 * 翻译成「HTTP 状态 + 业务码」双轨响应（design D14 的统一错误出口）。
 *
 * <p><b>为什么在 domain/support</b>：07 号规范 §1.1 把「领域异常等」定在 {@code domain/support/}；
 * 异常类型下沉到领域层后，{@code repository}（数据层边界校验）、后续的 {@code application}
 * 用例与 {@code domain} 策略可以共用同一个异常，不必各自造一套（与 prod 的
 * {@code domain/support/ProdBusinessException} 同构）。码值只取
 * {@code com.msz.common.api.ErrorCode} 常量，本类不自造码值。</p>
 *
 * <p><b>本组用途</b>：按月分表路由缺 {@code created_at} 时由
 * {@code repository/ShardingKeySupport} 抛 {@link com.msz.common.api.ErrorCode#PARAM_RANGE}
 * （1003）——「400 + 1003 且不落库」是任务 2.2 的可观测行为（父 agent Ruling 3 方案 a：
 * repository 边界校验后抛业务异常，**不**把 {@code IllegalStateException} 全局无差别映射成 1003）。
 * 后续任务的状态机（3007）、幂等（3008）、越权（2002）、MFA（2003）、对象不存在（3006）同用本类。</p>
 */
public final class TradeBusinessException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final int code;

    /**
     * @param code    平台业务码（{@code ErrorCode} 常量）
     * @param message 日志/排查用说明（响应体 {@code message} 仍取 {@code ErrorCode.message(int)}）
     */
    public TradeBusinessException(int code, String message) {
        super(message);
        this.code = code;
    }

    /** 平台业务码。 */
    public int code() {
        return code;
    }
}