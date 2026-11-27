package com.msz.prod.infrastructure.evidence;

/**
 * 存证链操作失败（design §2.4 / 变更设计 D5）：链尾写入失败或被并发改写时抛出。
 *
 * <p><b>语义</b>：存证是合规留痕，不允许静默放过——本异常必须穿出用例的事务边界，使
 * 「业务行更新 + 链尾推进」整体回滚；上层按 5002（依赖不可用/超时，可重试）翻译后经统一包络返回。</p>
 *
 * <p>本类不携带业务码：码值归 {@code controller/GlobalExceptionHandler} 与 {@code ErrorCode}，
 * 基础设施层不自造码值。</p>
 */
public final class EvidenceChainException extends RuntimeException {

    public EvidenceChainException(String message) {
        super(message);
    }

    public EvidenceChainException(String message, Throwable cause) {
        super(message, cause);
    }
}