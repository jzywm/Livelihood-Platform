package com.msz.prod.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.application.support.ReadFailureException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.context.annotation.Profile;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * CRED 只读客户端（任务 10.1，design D6 / C-10）：{@link CreditReadPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/cred/docs/openapi.yaml}，逐字不臆造）</p>
 * <ul>
 *   <li>{@code GET /cred/scores/{subjectId}} → {@code Envelope<CreditScoreResult>}：
 *       信用分取 {@code data.score}、维度取 {@code data.dims[]}（{@code ScoreDim}
 *       的 {@code name} / {@code weight} / {@code score}，{@code weight} 非必填、缺省按 {@code 0}）；
 *       源字段 → PROD 字段的转换只经 {@link CreditProfile#fromSource} 一处。</li>
 *   <li><b>{@code redblackStatus} 由信用分本地派生</b>（{@link #findRedBlackStatus}）：
 *       {@code GET /cred/redblack} 只有分页榜单（{@code page}/{@code pageSize}/{@code type}/
 *       {@code listType}/{@code category}），<b>没有按主体查询的参数</b>，无法按 {@code subjectId}
 *       取单条——因此本服务<b>不调用</b>该接口，改用 {@code creditScore ≥ 85 → RED}、
 *       {@code < 60 → BLACK}、其余或无信用分 → {@code NONE}（spec「CRED 只读与信用缺失降级」/
 *       design D6 的 CRED 行）。</li>
 * </ul>
 *
 * <p><b>请求头</b>：{@code X-Internal-Token}（{@code PROD_CRED_INTERNAL_TOKEN}，未配置不发）与
 * 网关 traceId 透传，统一走 {@link ClientHeaders}；读超时由装配侧取
 * {@code PROD_CRED_READ_TIMEOUT_MS}（缺省 {@code 2000}，E-21），连接与读超时同值。</p>
 *
 * <p><b>失败语义</b>（编译进 {@code GlobalExceptionHandler} 的单出口，不新增 advice）：</p>
 * <ul>
 *   <li>CRED {@code 404}（该主体无信用分记录）→ {@link Optional#empty()} / {@link RedBlackStatus#NONE}，
 *       列表侧按「无信用分」降级且<b>不阻断</b>（{@code 0.0} + {@code trusted=false}）；</li>
 *   <li>读超时 / 连接失败（{@link ResourceAccessException}）→ 原样上抛 → {@code 504} + {@code 5002}；</li>
 *   <li>其余 HTTP 错误（4xx 非 404 / 5xx）、信封不合法、字段越界 → {@link ReadFailureException}
 *       携带 {@code 5002}（依赖不可用）→ {@code 504} + {@code 5002}，<b>不返回半成品页</b>
 *       （{@code creditScore} 是契约必填，没有可信缺省）。</li>
 * </ul>
 *
 * <p><b>只读</b>：本类只有 GET，没有写 CRED 的方法，也不落权威数据副本（不做本地画像、不写库）。</p>
 */
@Profile("!stub")
public class CredClient implements CreditReadPort {

    /** CRED 信用分构成查询（A-07）。 */
    static final String SCORE_PATH = "/cred/scores/{subjectId}";

    /** 信用分合法区间（CRED 契约 {@code minimum: 0} / {@code maximum: 100}）。 */
    private static final double MIN_SCORE = 0D;

    private static final double MAX_SCORE = 100D;

    /** 红榜阈值：{@code creditScore ≥ 85} → {@code RED}（与 CRED 公示口径、本服务 trusted 同档）。 */
    static final double RED_MIN_SCORE = 85D;

    /** 黑榜阈值：{@code creditScore < 60} → {@code BLACK}（{@code 60~84} 维持 {@code NONE}）。 */
    static final double BLACK_MAX_SCORE = 60D;

    private static final ParameterizedTypeReference<CredResponse<ScoreResponse>> SCORE_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private static final Logger log = LoggerFactory.getLogger(CredClient.class);

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 CRED base URL 与读超时的客户端（由 {@code config/OutboundClientConfiguration} 装配）
     * @param internalToken 内部 Token（可空；空则不发 {@code X-Internal-Token}）
     */
    public CredClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    public Optional<CreditProfile> findCreditProfile(String subjectId) {
        String subject = trimToEmpty(subjectId);
        if (subject.isEmpty()) {
            return Optional.empty();
        }
        CredResponse<ScoreResponse> envelope;
        try {
            envelope = restClient.get()
                    .uri(SCORE_PATH, subject)
                    .headers(headers -> ClientHeaders.apply(headers, internalToken))
                    .retrieve()
                    .body(SCORE_TYPE);
        } catch (HttpClientErrorException e) {
            // ── 4xx 分流（spec「依赖返回不可用的请求形态」，任务 3.4）────────────────────
            if (e.getStatusCode().value() == 404) {
                // CRED 明确「该主体无信用分记录」→ NO_RECORD，如实降级（C-10）
                // 不伪造分数、不阻断列表。
                log.warn("CRED 无该主体的信用分记录（按无信用分降级）：subjectId={}", subject);
                return Optional.empty();
            }
            // 其余 4xx（含 400 + 1002「主体号形态非法」）→ 未解析 + 带主体号的 WARN。
            // MUST NOT 折成 504 + 5002：那是「依赖不可用」的语义，用它表达「我方送错了主体号」
            // 是把己方缺陷伪装成依赖故障（design D4；P-62 已有「误归 P-50」的前科）。
            log.warn("CRED 拒绝了主体号（视为未解析，按无信用分降级）：subjectId={} status={} reason={}",
                    subject, e.getStatusCode().value(), e.getStatusText());
            return Optional.empty();
        } catch (ResourceAccessException e) {
            // 只有真正的超时 / 连接失败才继续上抛 → 504 + 5002
            throw e;
        } catch (RestClientException e) {
            throw unavailable("读取 CRED 信用分失败 subjectId=" + subject, e);
        }
        ScoreResponse data = requireData(envelope, "信用分", subject);
        if (data.score() == null) {
            throw unavailable("CRED 信用分响应缺必填字段 score（subjectId=" + subject + "）", null);
        }
        double score = data.score();
        if (score < MIN_SCORE || score > MAX_SCORE) {
            throw unavailable("CRED 信用分越界（0~100），实际=" + score + " subjectId=" + subject, null);
        }
        return Optional.of(CreditProfile.fromSource(score, toDimensions(data.dims())));
    }

    @Override
    public RedBlackStatus findRedBlackStatus(String subjectId) {
        String subject = trimToEmpty(subjectId);
        if (subject.isEmpty()) {
            return RedBlackStatus.NONE;
        }
        // GET /cred/redblack 契约只有分页榜单（page/pageSize/type/listType/category），
        // **没有按主体查询的参数**，无法取「该主体的一条」；若硬拼 ?subjectId= 就是自造契约。
        // 因此红黑榜状态在 PROD 侧由信用分阈值派生（spec 出向依赖 > CRED 只读与信用缺失降级）：
        // creditScore ≥ 85 → RED、< 60 → BLACK、其余或无信用分 → NONE，与 CRED 公示口径一致。
        Optional<CreditProfile> profile = findCreditProfile(subject);
        if (profile.isEmpty()) {
            return RedBlackStatus.NONE;
        }
        return fromCreditScore(profile.get().creditScore());
    }

    /**
     * 信用分 → 红黑榜状态的本地派生口径（唯一实现）。
     *
     * <p>阈值与 CRED 公示口径一致（红榜 {@code ≥85} / 黑榜 {@code <60}），也与本服务
     * {@code trusted = creditScore >= 85} 的定档同源；{@code 60~84} 维持 {@code NONE}（不上红榜也不上黑榜）。</p>
     *
     * @param creditScore CRED 信用分（{@code 0~100}）
     * @return {@code RED} / {@code BLACK} / {@code NONE}
     */
    static RedBlackStatus fromCreditScore(double creditScore) {
        if (creditScore >= RED_MIN_SCORE) {
            return RedBlackStatus.RED;
        }
        if (creditScore < BLACK_MAX_SCORE) {
            return RedBlackStatus.BLACK;
        }
        return RedBlackStatus.NONE;
    }

    /** 信封与 {@code data} 的合法性判定：{@code code != 0} 或 {@code data} 缺失都按依赖失败处理。 */
    private static <T> T requireData(CredResponse<T> envelope, String label, String subject) {
        if (envelope == null) {
            throw unavailable("CRED " + label + "响应为空 subjectId=" + subject, null);
        }
        if (envelope.code() != ErrorCode.OK) {
            throw unavailable("CRED " + label + "响应 code=" + envelope.code() + " subjectId=" + subject, null);
        }
        if (envelope.data() == null) {
            throw unavailable("CRED " + label + "响应缺 data subjectId=" + subject, null);
        }
        return envelope.data();
    }

    /** {@code ScoreDim[]} → {@link CreditDimension}；{@code weight} 缺省按 0（契约非必填，不臆造权重）。 */
    private static List<CreditDimension> toDimensions(List<ScoreDimResponse> dims) {
        if (dims == null || dims.isEmpty()) {
            return List.of();
        }
        List<CreditDimension> values = new ArrayList<>(dims.size());
        for (ScoreDimResponse dim : dims) {
            if (dim == null || dim.score() == null) {
                throw unavailable("CRED 信用维度缺必填字段 score", null);
            }
            double weight = dim.weight() == null ? 0D : dim.weight();
            values.add(new CreditDimension(dim.name(), weight, dim.score()));
        }
        return values;
    }

    private static ReadFailureException unavailable(String message, Exception cause) {
        ReadFailureException failure = new ReadFailureException(ErrorCode.DEPENDENCY_TIMEOUT,
                cause == null ? message : message + "：" + cause.getMessage());
        if (cause != null) {
            failure.initCause(cause);
        }
        return failure;
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    /** CRED 统一信封（入向反序列化用；message / traceId / timestamp 不参与判断）。 */
    private record CredResponse<T>(int code, String message, T data) {
    }

    /** CRED {@code CreditScoreResult}（只取 score / dims）。 */
    private record ScoreResponse(Double score, List<ScoreDimResponse> dims) {
    }

    /** CRED {@code ScoreDim}（weight 非必填）。 */
    private record ScoreDimResponse(String name, Double weight, Double score) {
    }
}