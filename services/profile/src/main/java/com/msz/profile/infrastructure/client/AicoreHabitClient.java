package com.msz.profile.infrastructure.client;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.profile.application.port.AicoreUnavailableException;
import com.msz.profile.application.port.HabitSummaryPort;
import com.msz.profile.domain.model.HabitFailureReason;
import com.msz.profile.pojo.bo.HabitConclusionItem;
import com.msz.profile.pojo.bo.HabitEvidenceItem;
import com.msz.profile.pojo.bo.HabitFactorItem;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import com.msz.profile.application.port.HabitSummaryCommand;
import java.math.BigDecimal;
import java.net.SocketTimeoutException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * AICORE 习惯计算客户端（任务 3.1；{@link HabitSummaryPort} 的真实实现）。
 *
 * <p><b>被调契约</b>：{@code services/aicore/docs/openapi.yaml} 的
 * {@code x-external-interfaces.endpoints} 中 {@code POST /aicore/habit/summarize}——请求
 * {@code {accountId, periodStart, periodEnd, sampleSource, windowDays, minSampleCount, behaviorDailyAgg[]}}，
 * 响应 {@code data.{accountId, habits[], factors[], sampleSource, computedAt, isEmpty, windowDays}}。
 * <b>按契约构造与解析，不改契约</b>；字段名逐字取自该条目。</p>
 *
 * <p><b>鉴权</b>：内部 Token 头 {@code X-Internal-Token}（{@code PROFILE_INTERNAL_TOKEN}，与
 * {@code profile.internal-token} 同源；AICORE 侧缺 Token 回 401）。</p>
 *
 * <p><b>失败口径（R2）</b>：一切失败都收敛成 {@link AicoreUnavailableException} + 失败原因分类，
 * 由应用层「保留上一版结论 + 记失败指标」：</p>
 * <ul>
 *   <li>读超时 / 504（依赖超时或熔断，{@code 5002}）→ {@link HabitFailureReason#TIMEOUT}；</li>
 *   <li>连接失败 / 5xx → {@link HabitFailureReason#UNAVAILABLE}；</li>
 *   <li>4xx（400/401/422/429）、信封 {@code code != 0}、JSON 不可解析、必填字段缺失或越界 →
 *       {@link HabitFailureReason#INVALID_RESPONSE}。</li>
 * </ul>
 *
 * <p><b>不做的事</b>：不算任何习惯/因素（R5：算法只在 AICORE）、不重新发号（{@code habitId} /
 * {@code factorId} 原样回传，design D4）、不缓存、不落库。</p>
 */
public class AicoreHabitClient implements HabitSummaryPort {

    /** 服务端间共享内部 Token 头（与 AICORE {@code require_internal_token} 同名）。 */
    public static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";

    /** 契约路径（{@code x-external-interfaces} 逐字）。 */
    public static final String SUMMARIZE_PATH = "/aicore/habit/summarize";

    /** 平台信封的失败码阈值：{@code code == 0} 才是成功（与 {@code _common/ErrorCode} 一致）。 */
    private static final int ENVELOPE_OK = 0;

    /** 习惯类型六类（契约 {@code habits[].habitType.enum}；越界即响应不合法）。 */
    private static final Set<String> HABIT_TYPES = Set.of(
            "CATEGORY_PREF", "PRICE_BAND", "TIME_WINDOW", "FREQUENCY", "SUPPLIER_TRUST", "CHANNEL");

    /** 十类因素码（契约 {@code factors[].factorCode.enum}，唯一码表 design D5）。 */
    private static final Set<String> FACTOR_CODES = Set.of(
            "PRICE", "CREDIT", "TRACE", "REVIEW", "DELIVERY", "BRAND", "PROMO", "SPEC", "FRESHNESS", "CERT");

    /** 样本来源三值（契约 {@code sampleSource.enum}）。 */
    private static final Set<String> SAMPLE_SOURCES = Set.of("BEHAVIOR", "PURCHASE", "MIXED");

    /** 只用于把响应体读成树（避免依赖容器的消息转换器注册表）。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 AICORE base URL 与超时的客户端（由 {@code config/} 装配）
     * @param internalToken 内部 Token（空则不发该头；AICORE 侧会 401 → 记 {@code INVALID_RESPONSE}）
     */
    public AicoreHabitClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public HabitSummaryResult summarize(HabitSummaryCommand request) {
        if (request == null) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "习惯计算请求为空");
        }
        String body;
        try {
            body = restClient.post()
                    .uri(SUMMARIZE_PATH)
                    .headers(this::authHeaders)
                    .body(SummarizeWire.of(request))
                    .retrieve()
                    .body(String.class);
        } catch (HttpServerErrorException e) {
            throw new AicoreUnavailableException(reasonForStatus(e.getStatusCode()),
                    "AICORE 习惯计算失败：HTTP " + e.getStatusCode().value(), e);
        } catch (HttpClientErrorException e) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 习惯计算被拒绝：HTTP " + e.getStatusCode().value(), e);
        } catch (ResourceAccessException e) {
            throw new AicoreUnavailableException(reasonForFailure(e),
                    "AICORE 习惯计算不可达：" + rootCauseName(e), e);
        } catch (RestClientResponseException e) {
            throw new AicoreUnavailableException(reasonForStatus(e.getStatusCode()),
                    "AICORE 习惯计算失败：HTTP " + e.getStatusCode().value(), e);
        } catch (RestClientException e) {
            throw new AicoreUnavailableException(HabitFailureReason.UNAVAILABLE, "AICORE 习惯计算调用失败", e);
        }
        return parse(body, request);
    }

    private void authHeaders(HttpHeaders headers) {
        if (internalToken != null && !internalToken.isBlank()) {
            headers.set(INTERNAL_TOKEN_HEADER, internalToken.trim());
        }
    }

    /**
     * 解析契约响应信封（{@code Envelope<data>}）并逐字段校验。
     *
     * <p>任何「结构不对 / 必填缺失 / 枚举或范围越界」都按 {@code INVALID_RESPONSE} 失败，<b>不</b>用默认值
     * 补齐——凭空补一个权重就是伪造结论（R5）。</p>
     */
    private HabitSummaryResult parse(String body, HabitSummaryCommand request) {
        if (body == null || body.isBlank()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应为空");
        }
        JsonNode root;
        try {
            root = JSON.readTree(body);
        } catch (JsonProcessingException e) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应不是合法 JSON", e);
        }
        if (root == null || !root.isObject()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应不是 JSON 对象");
        }
        int code = root.path("code").asInt(Integer.MIN_VALUE);
        if (code != ENVELOPE_OK) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应信封失败：code=" + code);
        }
        JsonNode data = root.path("data");
        if (!data.isObject()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应缺少 data");
        }
        String accountId = requiredText(data, "accountId");
        if (!accountId.equals(request.accountId())) {
            // 回显不匹配说明响应对错了请求：宁可失败，也不把别人的结论写进本账户
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应 accountId 与请求不一致");
        }
        String sampleSource = requiredText(data, "sampleSource");
        if (!SAMPLE_SOURCES.contains(sampleSource)) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应 sampleSource 非法：" + sampleSource);
        }
        Instant computedAt = parseInstant(requiredText(data, "computedAt"));
        boolean isEmpty = data.path("isEmpty").asBoolean(false);
        int windowDays = data.path("windowDays").asInt(request.windowDays());
        List<HabitConclusionItem> habits = habits(data.path("habits"));
        List<HabitFactorItem> factors = factors(data.path("factors"));
        return new HabitSummaryResult(accountId, habits, factors, sampleSource, computedAt, isEmpty, windowDays);
    }

    private List<HabitConclusionItem> habits(JsonNode node) {
        if (!node.isArray()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应 habits 不是数组");
        }
        List<HabitConclusionItem> items = new ArrayList<>(node.size());
        for (JsonNode item : node) {
            if (!item.isObject()) {
                throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应 habits 元素不是对象");
            }
            String habitType = requiredText(item, "habitType");
            if (!HABIT_TYPES.contains(habitType)) {
                throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                        "AICORE 响应 habitType 非法：" + habitType);
            }
            items.add(new HabitConclusionItem(
                    requiredText(item, "habitId"),
                    habitType,
                    requiredText(item, "topicKey"),
                    requiredDecimal(item, "weight"),
                    requiredDecimal(item, "confidence"),
                    item.path("sampleCount").asInt(0),
                    evidence(item.path("evidence"))));
        }
        return items;
    }

    private List<HabitFactorItem> factors(JsonNode node) {
        if (!node.isArray()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应 factors 不是数组");
        }
        List<HabitFactorItem> items = new ArrayList<>(node.size());
        for (JsonNode item : node) {
            if (!item.isObject()) {
                throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应 factors 元素不是对象");
            }
            String factorCode = requiredText(item, "factorCode");
            if (!FACTOR_CODES.contains(factorCode)) {
                // 码表以画像契约为唯一来源（design D5）：码表外即响应不合法，不做兼容映射
                throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                        "AICORE 响应 factorCode 不在十码内：" + factorCode);
            }
            items.add(new HabitFactorItem(
                    requiredText(item, "factorId"),
                    factorCode,
                    requiredDecimal(item, "weight"),
                    requiredDecimal(item, "confidence"),
                    item.path("sampleCount").asInt(0),
                    evidence(item.path("evidence"))));
        }
        return items;
    }

    private List<HabitEvidenceItem> evidence(JsonNode node) {
        if (node.isMissingNode() || node.isNull()) {
            return List.of();
        }
        if (!node.isArray()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应 evidence 不是数组");
        }
        List<HabitEvidenceItem> items = new ArrayList<>(node.size());
        for (JsonNode item : node) {
            if (!item.isObject()) {
                throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE, "AICORE 响应 evidence 元素不是对象");
            }
            items.add(new HabitEvidenceItem(requiredText(item, "summary"), optionalText(item, "occurredAt")));
        }
        return items;
    }

    private static String requiredText(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (!value.isTextual() || value.asText().isBlank()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应缺必填字段：" + field);
        }
        return value.asText();
    }

    private static String optionalText(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isTextual() && !value.asText().isBlank() ? value.asText() : null;
    }

    private static BigDecimal requiredDecimal(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (!value.isNumber()) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应缺必填数值字段：" + field);
        }
        BigDecimal decimal = value.decimalValue();
        if (decimal.signum() < 0 || decimal.compareTo(BigDecimal.ONE) > 0) {
            // 契约 minimum 0 / maximum 1；越界值落进 decimal(5,4) 会变成截断/报错，宁可判响应不合法
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应 " + field + " 越界：" + decimal);
        }
        return decimal;
    }

    private static Instant parseInstant(String text) {
        try {
            return OffsetDateTime.parse(text).toInstant();
        } catch (DateTimeParseException e) {
            throw new AicoreUnavailableException(HabitFailureReason.INVALID_RESPONSE,
                    "AICORE 响应 computedAt 不是 ISO-8601 时刻：" + text, e);
        }
    }

    /**
     * HTTP 状态码 → 失败原因分类（包内可见，便于单测逐档断言）。
     *
     * @param status HTTP 状态
     * @return 504/408 → {@code TIMEOUT}；其余 5xx → {@code UNAVAILABLE}；其他 → {@code INVALID_RESPONSE}
     */
    static HabitFailureReason reasonForStatus(HttpStatusCode status) {
        int value = status == null ? 0 : status.value();
        if (value == 504 || value == 408) {
            return HabitFailureReason.TIMEOUT;
        }
        if (value >= 500) {
            return HabitFailureReason.UNAVAILABLE;
        }
        return HabitFailureReason.INVALID_RESPONSE;
    }

    /**
     * I/O 异常 → 失败原因分类（包内可见，便于单测断言「超时 vs 连接失败」）。
     *
     * @param failure RestClient 的 I/O 包装异常
     * @return 根因是套接字读/连超时 → {@code TIMEOUT}，其余 → {@code UNAVAILABLE}
     */
    static HabitFailureReason reasonForFailure(RestClientException failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof SocketTimeoutException) {
                return HabitFailureReason.TIMEOUT;
            }
        }
        // 连接被拒 / DNS 失败 / 其它 I/O 异常：依赖不可达，按 UNAVAILABLE 处理
        return HabitFailureReason.UNAVAILABLE;
    }

    private static String rootCauseName(Throwable failure) {
        Throwable cause = failure;
        while (cause.getCause() != null) {
            cause = cause.getCause();
        }
        return cause.getClass().getSimpleName();
    }

    /** 出向请求体（契约字段名逐字；{@code null} 的可选字段不出现，避免 AICORE 侧把 null 判成类型错）。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private record SummarizeWire(
            String accountId,
            String periodStart,
            String periodEnd,
            String sampleSource,
            int windowDays,
            int minSampleCount,
            List<DailyAggWire> behaviorDailyAgg) {

        static SummarizeWire of(HabitSummaryCommand request) {
            List<DailyAggWire> rows = new ArrayList<>(request.behaviorDailyAgg().size());
            for (HabitSummaryCommand.DailyAgg row : request.behaviorDailyAgg()) {
                rows.add(new DailyAggWire(
                        row.statDate() == null ? null : row.statDate().toString(),
                        row.eventType(),
                        row.categoryCode(),
                        row.eventCount(),
                        row.dwellSeconds(),
                        row.priceBand(),
                        row.factorSnapshot()));
            }
            return new SummarizeWire(
                    request.accountId(),
                    iso(request.periodStart()),
                    iso(request.periodEnd()),
                    request.sampleSource(),
                    request.windowDays(),
                    request.minSampleCount(),
                    rows);
        }

        private static String iso(LocalDate date) {
            return date == null ? null : date.toString();
        }
    }

    /** 一条行为日聚合（契约 {@code behaviorDailyAgg[]}）。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private record DailyAggWire(
            String statDate,
            String eventType,
            String categoryCode,
            int eventCount,
            int dwellSeconds,
            String priceBand,
            Map<String, Object> factorSnapshot) {
    }
}