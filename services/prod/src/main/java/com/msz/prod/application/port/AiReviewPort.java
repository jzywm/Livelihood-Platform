package com.msz.prod.application.port;

import java.util.Optional;

/**
 * AICORE 出向端口（C-11）：视觉审核与 OCR 的<b>异步提交 + 结果轮询</b>抽象，实现落
 * {@code infrastructure/client}（任务 10.2），由 {@code config/OutboundClientConfiguration} 装配。
 *
 * <p><b>只提交 / 只读约束</b>：本端口只声明「提交任务」与「按 taskId 查任务」两类方法，
 * <b>不写对方</b>、<b>不落权威数据副本</b>（不存媒体原文、不把 AICORE 结果建成第二套审核表）、
 * <b>结果不改写商品终态</b>（R-05/C8：AI 只标记不决策；任务号只进 Redis
 * {@code prod:aicore:task:{itemId}} 与审计日志）。</p>
 *
 * <p><b>失败语义</b>（由实现翻译，端口不定义异常码）：提交受理成功即返回 {@code taskId}（不等待结果，
 * 视觉 {@code 200} / OCR {@code 202}）；任务不存在 {@code 404} 返回 {@link Optional#empty()}；
 * 通道失败 {@code 502} + {@code 4003}、超时 {@code 504} + {@code 5002} 由统一错误出口处理。</p>
 */
public interface AiReviewPort {

    /**
     * 提交视觉审核（{@code POST /aicore/vision/reviews}，受理码 {@code 200}）。
     *
     * @param submission 图片对象键与业务类型
     * @return AICORE 受理返回的 {@code taskId}（非空）
     */
    String submitVisionReview(VisionReviewSubmission submission);

    /**
     * 提交 OCR（{@code POST /aicore/ocr}，受理码 {@code 202}，{@code 200} 仅容错）。
     *
     * @param submission 图片对象键与文档类型
     * @return AICORE 受理返回的 {@code taskId}（非空）
     */
    String submitOcr(OcrSubmission submission);

    /**
     * 按任务号取任务结果（{@code GET /aicore/tasks/{taskId}}）。
     *
     * @param taskId 提交时受理返回的任务号
     * @return 任务状态快照；任务不存在（{@code 404}）返回 {@link Optional#empty()}
     */
    Optional<AiTaskResult> findTask(String taskId);
}