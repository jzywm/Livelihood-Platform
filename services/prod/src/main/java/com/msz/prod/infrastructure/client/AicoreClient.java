package com.msz.prod.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.port.AiTaskResult;
import com.msz.prod.application.port.AiTaskStatus;
import com.msz.prod.application.port.OcrSubmission;
import com.msz.prod.application.port.VisionReviewSubmission;
import com.msz.prod.application.support.ReadFailureException;
import java.util.List;
import java.util.Optional;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.context.annotation.Profile;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * AICORE 出向客户端（任务 10.2，design D6 / C-11）：{@link AiReviewPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/aicore/docs/openapi.yaml}，逐字不臆造）</p>
 * <ul>
 *   <li>{@code POST /aicore/vision/reviews}（受理码 {@code 200}）：请求
 *       {@code {images[1..9], bizType}}，响应 {@code Envelope<TaskAccepted>}，取 {@code data.taskId}；</li>
 *   <li>{@code POST /aicore/ocr}（受理码 {@code 202}，{@code 200} 仅容错）：请求
 *       {@code {imageKey, docType}}，同样取 {@code data.taskId}；</li>
 *   <li>{@code GET /aicore/tasks/{taskId}}：取 {@code data.taskId} / {@code data.status}
 *       （{@code PROCESSING} / {@code SUCCEEDED} / {@code FAILED} / {@code MANUAL_REVIEW}）。</li>
 * </ul>
 *
 * <p><b>异步口径</b>：提交只等「受理」，不阻塞到出结果；任务号原样返回给调用方，由调用方写
 * {@code prod:aicore:task:{itemId}} 与审计日志（{@code item} 表无任务列）。</p>
 *
 * <p><b>失败语义</b>（统一走 {@code GlobalExceptionHandler}，不新增 advice）：</p>
 * <ul>
 *   <li>读超时 / 连接失败（{@link ResourceAccessException}）→ 原样上抛 → {@code 504} + {@code 5002}；</li>
 *   <li>通道失败（其余 4xx/5xx、信封不合法、响应缺 {@code taskId}）→ {@link ReadFailureException}
 *       携带 {@code 4003} → HTTP {@code 502}，语义是「AI 标记缺席、转人工复核」；</li>
 *   <li>任务不存在（{@code 404}）→ {@link Optional#empty()}。</li>
 * </ul>
 *
 * <p><b>AI 只标记不决策（R-05 / C8）</b>：本类只处理「提交」与「查任务」两类只读/只提交动作，
 * <b>没有任何写 {@code item} 的能力</b>——构造参数里没有 {@code ItemMapper} / {@code SqlSessionFactory}，
 * 类里也没有 {@code ItemStatus} 的引用，因此 AI 结果（含 {@code FAILED} / {@code MANUAL_REVIEW}）
 * 不可能改写商品终态，任务号也不落库。{@code AiReviewClientTest} 用「提交 + 轮询到 SUCCEEDED 后
 * 商品行状态不变」与「构造依赖白名单」做双向反向断言。</p>
 */
@Profile("!stub")
public class AicoreClient implements AiReviewPort {

    /** 视觉审核提交（K-03）。 */
    static final String VISION_REVIEW_PATH = "/aicore/vision/reviews";

    /** OCR 提交（K-01）。 */
    static final String OCR_PATH = "/aicore/ocr";

    /** 异步任务查询（K-02）。 */
    static final String TASK_PATH = "/aicore/tasks/{taskId}";

    /** 契约 {@code VisionReviewSubmitRequest.images} 的张数区间。 */
    private static final int MIN_IMAGES = 1;

    private static final int MAX_IMAGES = 9;

    private static final ParameterizedTypeReference<AiCoreResponse<TaskAcceptedResponse>> TASK_ACCEPTED_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private static final ParameterizedTypeReference<AiCoreResponse<TaskResultResponse>> TASK_RESULT_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 AICORE base URL 与读超时的客户端（由 {@code config/OutboundClientConfiguration} 装配）
     * @param internalToken 内部 Token（可空；空则不发 {@code X-Internal-Token}）
     */
    public AicoreClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public String submitVisionReview(VisionReviewSubmission submission) {
        if (submission == null) {
            throw new IllegalArgumentException("视觉审核提交内容为空");
        }
        List<String> images = submission.imageKeys();
        if (images.size() < MIN_IMAGES || images.size() > MAX_IMAGES) {
            throw new IllegalArgumentException(
                    "视觉审核 images 必须为 " + MIN_IMAGES + "~" + MAX_IMAGES + " 张，实际=" + images.size());
        }
        if (submission.bizType().isEmpty()) {
            throw new IllegalArgumentException("视觉审核 bizType 必填");
        }
        TaskAcceptedResponse accepted = post(TASK_ACCEPTED_TYPE, VISION_REVIEW_PATH,
                new VisionReviewBody(images, submission.bizType()), "视觉审核");
        return requireTaskId(accepted, "视觉审核");
    }

    @Override
    public String submitOcr(OcrSubmission submission) {
        if (submission == null) {
            throw new IllegalArgumentException("OCR 提交内容为空");
        }
        if (submission.imageKey().isEmpty()) {
            throw new IllegalArgumentException("OCR imageKey 必填");
        }
        if (submission.docType().isEmpty()) {
            throw new IllegalArgumentException("OCR docType 必填");
        }
        TaskAcceptedResponse accepted = post(TASK_ACCEPTED_TYPE, OCR_PATH,
                new OcrBody(submission.imageKey(), submission.docType()), "OCR");
        return requireTaskId(accepted, "OCR");
    }

    @Override
    public Optional<AiTaskResult> findTask(String taskId) {
        String id = taskId == null ? "" : taskId.trim();
        if (id.isEmpty()) {
            return Optional.empty();
        }
        AiCoreResponse<TaskResultResponse> envelope;
        try {
            envelope = restClient.get()
                    .uri(TASK_PATH, id)
                    .headers(headers -> ClientHeaders.apply(headers, internalToken))
                    .retrieve()
                    .body(TASK_RESULT_TYPE);
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        } catch (ResourceAccessException e) {
            throw e;
        } catch (RestClientException e) {
            throw channelFailed("查询 AICORE 任务失败 taskId=" + id, e);
        }
        TaskResultResponse data = requireData(envelope, "任务查询", id);
        String status = data.status();
        return Optional.of(new AiTaskResult(data.taskId() == null || data.taskId().isBlank() ? id : data.taskId(),
                statusOf(status)));
    }

    private TaskAcceptedResponse post(ParameterizedTypeReference<AiCoreResponse<TaskAcceptedResponse>> type,
                                      String path, Object body, String label) {
        AiCoreResponse<TaskAcceptedResponse> envelope;
        try {
            envelope = restClient.post()
                    .uri(path)
                    .headers(headers -> ClientHeaders.apply(headers, internalToken))
                    .body(body)
                    .retrieve()
                    .body(type);
        } catch (ResourceAccessException e) {
            throw e;
        } catch (RestClientException e) {
            // 通道失败：HTTP 502 + 4003，语义「AI 标记缺席，转人工复核」（spec 出向依赖 Scenario）
            throw channelFailed("提交 AICORE " + label + " 失败", e);
        }
        return requireData(envelope, label + "受理", "");
    }

    /** 任务号是受理结果的必填字段（{@code TaskAccepted.required = [taskId, status]}），缺失按通道失败。 */
    private static String requireTaskId(TaskAcceptedResponse accepted, String label) {
        String taskId = accepted.taskId();
        if (taskId == null || taskId.isBlank()) {
            throw channelFailed("AICORE " + label + "受理响应缺 taskId", null);
        }
        return taskId.trim();
    }

    private static <T> T requireData(AiCoreResponse<T> envelope, String label, String detail) {
        if (envelope == null) {
            throw channelFailed("AICORE " + label + "响应为空 " + detail, null);
        }
        if (envelope.code() != ErrorCode.OK) {
            throw channelFailed("AICORE " + label + "响应 code=" + envelope.code() + " " + detail, null);
        }
        if (envelope.data() == null) {
            throw channelFailed("AICORE " + label + "响应缺 data " + detail, null);
        }
        return envelope.data();
    }

    /** 契约 {@code TaskStatus} 四值 → PROD 侧 {@link AiTaskStatus}；缺省/未知按「仍处理中」处理（不误判成功）。 */
    static AiTaskStatus statusOf(String status) {
        if (status == null) {
            return AiTaskStatus.PROCESSING;
        }
        return switch (status.trim()) {
            case "SUCCEEDED" -> AiTaskStatus.SUCCEEDED;
            case "FAILED" -> AiTaskStatus.FAILED;
            case "MANUAL_REVIEW" -> AiTaskStatus.MANUAL_REVIEW;
            default -> AiTaskStatus.PROCESSING;
        };
    }

    private static ReadFailureException channelFailed(String message, Exception cause) {
        ReadFailureException failure = new ReadFailureException(ErrorCode.AI_API_FAILED,
                cause == null ? message : message + "：" + cause.getMessage());
        if (cause != null) {
            failure.initCause(cause);
        }
        return failure;
    }

    /** AICORE 统一信封（入向反序列化用）。 */
    private record AiCoreResponse<T>(int code, String message, T data) {
    }

    /** AICORE {@code TaskAccepted}（required {@code taskId} / {@code status}）。 */
    private record TaskAcceptedResponse(String taskId, String status) {
    }

    /** AICORE {@code TaskResult} 子集：任务号 + 状态（结果体不进 PROD，只进审计）。 */
    private record TaskResultResponse(String taskId, String status) {
    }

    /** AICORE {@code VisionReviewSubmitRequest} 子集（images / bizType 必填）。 */
    private record VisionReviewBody(List<String> images, String bizType) {
    }

    /** AICORE {@code OcrRequest} 子集（imageKey / docType 必填）。 */
    private record OcrBody(String imageKey, String docType) {
    }
}