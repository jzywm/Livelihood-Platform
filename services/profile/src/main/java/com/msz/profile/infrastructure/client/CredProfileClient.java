package com.msz.profile.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.port.CredCaller;
import com.msz.profile.application.port.CredMerchantArchive;
import com.msz.profile.application.port.CredMerchantSnapshot;
import com.msz.profile.application.port.CredProfilePort;
import com.msz.profile.application.port.CredUnavailableException;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.function.Consumer;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * CRED 商铺档案与信用分客户端（任务 7.2，design D7）：{@link CredProfilePort} 的真实实现。
 *
 * <p><b>被调契约（以 {@code services/cred/docs/openapi.yaml} 为准，不臆造）</b></p>
 * <ul>
 *   <li>{@code GET /cred/merchants/{merchantId}} → {@code Envelope<MerchantDetail>}，
 *       档案在 {@code data.archive}（{@code MerchantArchive}）；404 → {@code 3006}；</li>
 *   <li>{@code GET /cred/scores/{subjectId}} → {@code Envelope<CreditScoreResult>}，
 *       信用分取 {@code data.score}（<b>不是</b>档案里的 {@code creditScore}，C-10）；
 *       404 → 该主体无信用分记录，按 C-10 降级为「无信用分」，不自行计算。</li>
 * </ul>
 *
 * <p><b>鉴权</b>：内部 Token 头 {@code X-Internal-Token}（{@code PROFILE_INTERNAL_TOKEN}，design D7）；
 * 同时<b>原样转发</b>网关注入的 {@code X-User-Id} / {@code X-User-Role}——CRED 这两个 operation 是前端
 * operation，dev profile 下由 {@code TrustedHeaderAuthFilter} 校验身份头，只带内部 Token 会被 401/403。
 * 这是与 design D7「内部 Token」字面描述的偏差，已在交付说明中登记。</p>
 *
 * <p><b>失败口径</b>：404（商户）→ {@link Optional#empty()}；404（信用分）→ 无信用分；其余 HTTP 错误、
 * 连接失败、超时、信封不合法 → {@link CredUnavailableException}（应用层映射 5002）。
 * 不静默伪造分数、不把依赖故障伪装成 404。</p>
 *
 * <p><b>只读</b>：本类只有 GET，没有写 CRED 的方法。</p>
 */
public class CredProfileClient implements CredProfilePort {

    /** 服务端间共享内部 Token 头（与 {@code profile.internal-token} 同口径）。 */
    public static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    /** 网关身份头（CRED 前端 operation 的身份校验入参）。 */
    public static final String USER_ID_HEADER = "X-User-Id";

    /** 网关角色头（CRED dev profile 的角色校验入参）。 */
    public static final String USER_ROLE_HEADER = "X-User-Role";

    /** CRED 一店一档聚合（A-02）。 */
    private static final String MERCHANT_PATH = "/cred/merchants/{merchantId}";

    /** CRED 信用分构成查询（A-07）。 */
    private static final String SCORE_PATH = "/cred/scores/{subjectId}";

    private static final ParameterizedTypeReference<CredResponse<MerchantDetailResponse>> MERCHANT_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private static final ParameterizedTypeReference<CredResponse<CreditScoreResponse>> SCORE_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 CRED base URL 与超时的客户端（由 {@code config/} 装配）
     * @param internalToken 内部 Token（{@code PROFILE_INTERNAL_TOKEN}，可空；空则不发该头）
     */
    public CredProfileClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public Optional<CredMerchantSnapshot> fetch(String merchantId, CredCaller caller) {
        MerchantDetailResponse detail = merchantDetail(merchantId, caller);
        if (detail == null) {
            return Optional.empty();
        }
        CreditScoreResponse score = creditScore(merchantId, caller);
        return Optional.of(new CredMerchantSnapshot(
                toArchive(detail.archive()),
                score == null ? null : score.score(),
                score == null ? null : score.updatedAt()));
    }

    /**
     * 读 CRED 一店一档。
     *
     * @return 档案；CRED 404（商户不存在）→ {@code null}
     */
    private MerchantDetailResponse merchantDetail(String merchantId, CredCaller caller) {
        CredResponse<MerchantDetailResponse> envelope;
        try {
            envelope = restClient.get()
                    .uri(MERCHANT_PATH, merchantId)
                    .headers(headers(caller))
                    .retrieve()
                    .body(MERCHANT_TYPE);
        } catch (HttpClientErrorException.NotFound e) {
            return null;
        } catch (RestClientException e) {
            throw new CredUnavailableException("读取 CRED 商户档案失败", e);
        }
        if (envelope == null || envelope.code() != ErrorCode.OK
                || envelope.data() == null || envelope.data().archive() == null) {
            throw new CredUnavailableException("CRED 商户档案响应不合法");
        }
        return envelope.data();
    }

    /**
     * 读 CRED 信用分（{@code score} 字段）。
     *
     * @return 信用分；CRED 404（无该主体信用分记录）→ {@code null}（降级为「无信用分」）
     */
    private CreditScoreResponse creditScore(String merchantId, CredCaller caller) {
        CredResponse<CreditScoreResponse> envelope;
        try {
            envelope = restClient.get()
                    .uri(SCORE_PATH, merchantId)
                    .headers(headers(caller))
                    .retrieve()
                    .body(SCORE_TYPE);
        } catch (HttpClientErrorException.NotFound e) {
            // C-10：CRED 404 → 该主体无信用分，如实降级，不回落档案分、不自行计算
            return null;
        } catch (RestClientException e) {
            throw new CredUnavailableException("读取 CRED 信用分失败", e);
        }
        if (envelope == null || envelope.code() != ErrorCode.OK) {
            throw new CredUnavailableException("CRED 信用分响应不合法");
        }
        return envelope.data();
    }

    private Consumer<HttpHeaders> headers(CredCaller caller) {
        return headers -> {
            if (internalToken != null && !internalToken.isBlank()) {
                headers.set(INTERNAL_TOKEN_HEADER, internalToken.trim());
            }
            if (caller != null && caller.accountId() != null && !caller.accountId().isBlank()) {
                headers.set(USER_ID_HEADER, caller.accountId().trim());
            }
            if (caller != null && caller.role() != null && !caller.role().isBlank()) {
                headers.set(USER_ROLE_HEADER, caller.role().trim());
            }
        };
    }

    private static CredMerchantArchive toArchive(ArchiveResponse archive) {
        return new CredMerchantArchive(
                archive.merchantId(),
                archive.name(),
                archive.category(),
                archive.license() == null ? null : archive.license().licenseNo(),
                archive.license() == null ? null : archive.license().validTo(),
                copyOf(archive.punishments()),
                copyOf(archive.inspections()),
                archive.complaintRate(),
                archive.reviewRate(),
                copyOf(archive.anomalyTags()));
    }

    private static List<String> copyOf(List<String> values) {
        return values == null ? List.of() : List.copyOf(values);
    }

    /** CRED 统一信封（入向反序列化用；只取 code / data，message / traceId / timestamp 不参与判断）。 */
    private record CredResponse<T>(int code, String message, T data) {
    }

    /** CRED {@code MerchantDetail}：本客户端只取档案块（价目 / 承诺 / 禁入不在商铺画像口径内）。 */
    private record MerchantDetailResponse(ArchiveResponse archive) {
    }

    /** CRED {@code MerchantArchive}（字段逐个对齐 openapi，不增不减）。 */
    private record ArchiveResponse(
            String merchantId,
            String name,
            String category,
            LicenseResponse license,
            List<String> punishments,
            List<String> inspections,
            BigDecimal complaintRate,
            BigDecimal reviewRate,
            List<String> anomalyTags) {
    }

    /** CRED {@code MerchantArchive.license}。 */
    private record LicenseResponse(String licenseNo, String validTo) {
    }

    /** CRED {@code CreditScoreResult}（只取商铺画像需要的 score / updatedAt）。 */
    private record CreditScoreResponse(BigDecimal score, String updatedAt) {
    }
}