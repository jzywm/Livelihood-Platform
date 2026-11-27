package com.msz.prod.infrastructure.client;

import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.AiTaskResult;
import com.msz.prod.application.port.AiTaskStatus;
import com.msz.prod.application.port.OcrSubmission;
import com.msz.prod.application.port.VisionReviewSubmission;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * AICORE 端口桩（任务 10.3，design D6）：<b>只在 {@code -Pstub} 构建 + {@code spring.profiles.active=stub}
 * 下存在</b>，与生产实现 {@link AicoreClient}（{@code @Profile("!stub")}）互斥。
 *
 * <p><b>契约一致性</b>：受理返回的任务号与 {@code services/aicore/docs/openapi.yaml} 的
 * {@code TaskAccepted.taskId} 同形——{@code task_} + 创建月 {@code yyyyMM} + 21 位十六进制，
 * <b>总长恒 32</b>，满足契约的 {@code pattern}/{@code maxLength}；任务状态取 {@code TaskStatus}
 * 的合法枚举值（受理后 {@code PROCESSING}）；任务不存在按契约 {@code 404} 语义返回
 * {@link Optional#empty()}。必填字段（{@code taskId} / {@code status}）<b>永不为空</b>。</p>
 *
 * <p><b>只标记不决策（R-05/C8）</b>：桩只签发任务号与状态，不改写任何商品终态、不落库；
 * 与生产实现同样没有写 {@code item} 的能力。</p>
 */
@Component
@Profile("stub")
public class StubAiReviewClient implements AiReviewPort {

    /** 任务号前缀（契约 {@code TaskAccepted.taskId} 形态）。 */
    public static final String TASK_PREFIX = "task_";

    /** 任务号内嵌的创建月格式（{@code yyyyMM}）。 */
    private static final DateTimeFormatter MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyyMM");

    private final AtomicLong sequence = new AtomicLong();

    private final Map<String, AiTaskResult> tasks = new LinkedHashMap<>();

    @Override
    public String submitVisionReview(VisionReviewSubmission submission) {
        return issue();
    }

    @Override
    public String submitOcr(OcrSubmission submission) {
        return issue();
    }

    @Override
    public Optional<AiTaskResult> findTask(String taskId) {
        String id = taskId == null ? "" : taskId.trim();
        if (id.isEmpty()) {
            return Optional.empty();
        }
        return Optional.ofNullable(tasks.get(id));
    }

    /** 签发一个契约同形任务号并登记为 {@code PROCESSING}（受理态）。 */
    private String issue() {
        String taskId = TASK_PREFIX
                + LocalDate.now().format(MONTH_FORMAT)
                + String.format("%021x", sequence.incrementAndGet());
        tasks.put(taskId, new AiTaskResult(taskId, AiTaskStatus.PROCESSING));
        return taskId;
    }
}