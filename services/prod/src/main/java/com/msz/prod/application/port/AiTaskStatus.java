package com.msz.prod.application.port;

/**
 * AICORE 异步任务状态（对应 AICORE {@code TaskStatus}：{@code PROCESSING}/{@code SUCCEEDED}/{@code FAILED}/
 * {@code MANUAL_REVIEW}）。
 *
 * <p>该状态只描述「对方任务执行到哪一步」，<b>不是商品状态</b>：任何取值都不得写回
 * {@code item.status}（R-05/C8，AI 只标记不决策）。</p>
 */
public enum AiTaskStatus {

    /** 处理中（受理成功，结果未出）。 */
    PROCESSING,

    /** 处理成功（结果可读）。 */
    SUCCEEDED,

    /** 处理失败（如通道失败，按 502 + 4003 转人工复核）。 */
    FAILED,

    /** 需人工复核（AI 结论不足以自动处置）。 */
    MANUAL_REVIEW
}