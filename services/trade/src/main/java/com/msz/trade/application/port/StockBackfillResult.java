package com.msz.trade.application.port;

/**
 * 库存回补出口出参（任务 6.1 / design D7 / 口径 {@code P-30}）。
 *
 * <p><b>{@code executed=false} 是当前唯一合法结果</b>：回补机制未定档，默认实现只记
 * 「回补待定 P-30」并返回未执行。该结果<b>只进日志</b>，不得进入任何 HTTP 响应——
 * 契约要求取消/关单响应不含回补结果或剩余库存数字。</p>
 *
 * @param executed 是否真的执行了回补（默认实现恒 {@code false}）
 * @param reason   未执行/失败原因（可读中文，仅用于日志与排障）
 */
public record StockBackfillResult(boolean executed, String reason) {

    /** 未执行（机制未定档 / 重复触发 / 出口异常）。 */
    public static StockBackfillResult skipped(String reason) {
        return new StockBackfillResult(false, reason);
    }
}