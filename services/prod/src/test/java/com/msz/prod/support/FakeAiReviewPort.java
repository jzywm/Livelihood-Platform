package com.msz.prod.support;

import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.AiTaskResult;
import com.msz.prod.application.port.AiTaskStatus;
import com.msz.prod.application.port.OcrSubmission;
import com.msz.prod.application.port.VisionReviewSubmission;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * {@link AiReviewPort} 的测试假件（不连 AICORE）：记录提交次数并按 taskId 返回任务快照。
 *
 * <p>组 6 全是读接口，不应触发任何 AI 审核提交；读接口测试注入本假件并断言
 * {@link #submissions()} 为 0，作为「读路径不改写商品终态、不调用 AI」的反向证据
 * （R-05/C8）。任务 10.2 的真实客户端不在本组依赖内。</p>
 */
public final class FakeAiReviewPort implements AiReviewPort {

    private final Map<String, AiTaskResult> tasks = new LinkedHashMap<>();

    private int submissions;

    private RuntimeException failure;

    /** 最近一次图片审核提交的快照（断言归一张数 / 截断 9 张用）。 */
    private VisionReviewSubmission lastVisionSubmission;

    @Override
    public String submitVisionReview(VisionReviewSubmission submission) {
        if (failure != null) {
            throw failure;
        }
        submissions++;
        lastVisionSubmission = submission;
        String taskId = "task-vision-" + submissions;
        tasks.put(taskId, new AiTaskResult(taskId, AiTaskStatus.PROCESSING));
        return taskId;
    }

    /** 让后续提交抛异常（模拟 AICORE 通道失败/超时；提交次数不增加）。 */
    public FakeAiReviewPort failingWith(RuntimeException error) {
        this.failure = error;
        return this;
    }

    @Override
    public String submitOcr(OcrSubmission submission) {
        submissions++;
        String taskId = "task-ocr-" + submissions;
        tasks.put(taskId, new AiTaskResult(taskId, AiTaskStatus.PROCESSING));
        return taskId;
    }

    @Override
    public Optional<AiTaskResult> findTask(String taskId) {
        return Optional.ofNullable(tasks.get(taskId));
    }

    /** 提交次数（任务号签发次数）。 */
    public int submissions() {
        return submissions;
    }

    /** 最近一次图片审核提交（未提交返回 {@code null}）。 */
    public VisionReviewSubmission lastVisionSubmission() {
        return lastVisionSubmission;
    }

    /** 直接登记一个任务结果（供轮询用；本组读接口不使用）。 */
    public FakeAiReviewPort withTask(String taskId, AiTaskStatus status) {
        tasks.put(taskId, new AiTaskResult(taskId, status));
        return this;
    }
}