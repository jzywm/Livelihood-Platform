package com.msz.trade.application.port;

/**
 * 分账结果（{@link SplitPort#execute(SplitCommand)} 的返回值）。
 *
 * <p>本期只有「执行 / 未执行」两态：桩永远返回 {@code executed=false}，
 * {@code reason} 是给日志与排查看的可辨识文本（含「分账未执行」与 {@code P-30} 承接说明），
 * <b>不</b>映射成分账状态枚举——{@code SplitInfo.status} 由应用层按契约回 {@code PENDING}。</p>
 *
 * @param executed 是否已实际执行分账（本期恒 {@code false}）
 * @param reason   未执行 / 失败原因（可辨识文本，不对外暴露为业务错误）
 */
public record SplitResult(boolean executed, String reason) {
}
