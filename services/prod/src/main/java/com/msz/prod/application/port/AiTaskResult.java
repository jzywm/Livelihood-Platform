package com.msz.prod.application.port;

/**
 * 一次 AICORE 任务查询的不可变结果（{@code GET /aicore/tasks/{taskId}} 的 {@code TaskResult} 子集）。
 *
 * <p><b>边界</b>：只带任务号与任务状态，不带媒体原文、不落权威数据副本；任务号只允许进
 * Redis {@code prod:aicore:task:{itemId}} 与审计日志，<b>不改写商品终态</b>（R-05/C8）。</p>
 *
 * @param taskId 任务号（提交时由 AICORE 受理返回）
 * @param status 任务状态；{@code null} 归一为 {@link AiTaskStatus#PROCESSING}
 */
public record AiTaskResult(String taskId, AiTaskStatus status) {

    /** 状态缺省归一：查询结果缺 status 时按「仍处理中」处理，避免误判为成功。 */
    public AiTaskResult {
        taskId = taskId == null ? "" : taskId.trim();
        status = status == null ? AiTaskStatus.PROCESSING : status;
    }
}