package com.msz.cred.application.score;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.CreditScorePolicy;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.ScoreEventResult;
import com.msz.cred.pojo.dto.ScoreEventRequest;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.repository.CreditScoreDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Objects;
import org.springframework.stereotype.Service;

/**
 * 评分事件上报用例（服务端间 {@code POST /cred/score/events}，契约
 * {@code x-external-interfaces}，openapi.yaml:1177-1216）。
 *
 * <p><b>幂等（spec「重复业务单号只生效一次」）</b>：键固定为
 * {@code cred:score:event:{source}:{bizId}}，经 {@link IdempotencyExecutor} 抢占/回放：首次执行写库并回填
 * 结果，同键重放原样返回首次结果，<b>不再次读库、不再写库</b>。业务场景名只用于识别跨场景键复用。</p>
 *
 * <p><b>写入口径（design D7）</b>：{@code score = clamp(旧分 + points, 0, 100)}（夹紧唯一出处
 * {@link CreditScorePolicy#clamp}）、{@code version + 1}、{@code updated_source = source}、
 * {@code updated_at = now}；{@code points < 0} 时向 {@code deductions} 追加
 * {@code {reason: eventType, points, at, appealable: true}}；{@code points >= 0} <b>不</b>追加。
 * {@code dims} 不随事件重算：既有行原样保留，首次建行按 {@link ScoreDimPolicy} 的 0.6/0.4 两维写入
 * （分数取当前总分）。</p>
 *
 * <p><b>鉴权边界（design D6）</b>：{@code X-Internal-Token} 校验由 {@code InternalTokenFilter} 在
 * Filter 层完成（缺失/不匹配 → 401 且不触库），本类<b>不</b>再校验 Token、也<b>不</b>产生 401。</p>
 *
 * <p><b>错误码（design D13）</b>：只复用平台既有码——缺字段 1001、非法类型/主体号 1002、落库异常 5001、
 * 结果回放解析失败 5000；不新增错误码。</p>
 *
 * <p><b>分层（G-04 / G-05）</b>：本类只用 {@link CreditScoreDao} 的既有方法（{@code select} /
 * {@code saveScore}），不新增 DAO 方法、不写 SQL、不含 Web 类型。</p>
 */
@Service
public class ScoreEventService {

    /** 幂等场景名（仅用于识别「同一键被其它场景复用」，不参与结果判定）。 */
    private static final String SCENE = "cred.score.event";

    /** 幂等键前缀（design D7 逐字：{@code cred:score:event:{source}:{bizId}}）。 */
    private static final String KEY_PREFIX = "cred:score:event:";

    /** 幂等结果载荷（首次结果回放用）与 {@code deductions} 列共用的 JSON 读写器。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private final CreditScoreDao creditScoreDao;
    private final IdempotencyExecutor idempotencyExecutor;

    public ScoreEventService(CreditScoreDao creditScoreDao, IdempotencyExecutor idempotencyExecutor) {
        this.creditScoreDao = Objects.requireNonNull(creditScoreDao, "creditScoreDao");
        this.idempotencyExecutor = Objects.requireNonNull(idempotencyExecutor, "idempotencyExecutor");
    }

    /**
     * 受理一条评分事件（首次生效 / 同键重放）。
     *
     * @param request 服务端间报文（六个字段均必填）
     * @param now     本次写入的业务时间（{@code updated_at} 与扣分明细 {@code at} 的唯一来源）
     * @return 首次写入后的快照；同 {@code source + bizId} 重放时返回同一快照
     * @throws CredBusinessException 缺字段 1001、主体类型/主体号非法 1002、扣分明细损坏 5001
     */
    public ScoreEventResult report(ScoreEventRequest request, LocalDateTime now) {
        Objects.requireNonNull(now, "now");
        if (request == null) {
            throw missing("请求体");
        }
        String source = requireText(request.source(), "source");
        String bizId = requireText(request.bizId(), "bizId");
        String subjectNo = requireText(request.subjectId(), "subjectId");
        String eventType = requireText(request.eventType(), "eventType");
        SubjectType subjectType = subjectType(request.subjectType());
        BigDecimal points = requirePoints(request.points());
        long subjectId = ScoreSubjects.parseId(subjectNo);

        String key = KEY_PREFIX + source + ":" + bizId;
        String payload = idempotencyExecutor.execute(SCENE, key,
                () -> toPayload(apply(subjectType, subjectId, eventType, points, source, now)));
        return fromPayload(payload);
    }

    /** 首次执行：读旧行 → 夹紧 → 组装新行 → 版本锁写入 → 返回写后快照。 */
    private ScoreEventResult apply(SubjectType subjectType, long subjectId, String eventType,
                                   BigDecimal points, String source, LocalDateTime now) {
        CreditScore existing = creditScoreDao.select(subjectType.code(), subjectId);
        int currentVersion = existing == null || existing.getVersion() == null
                ? 0 : existing.getVersion();
        BigDecimal oldScore = existing == null || existing.getScore() == null
                ? BigDecimal.ZERO : existing.getScore();
        BigDecimal newScore = CreditScorePolicy.clamp(oldScore.add(points));

        // design D7：dims 不随事件重算；首次建行按 0.6/0.4 两维写入（分数取当前总分）。
        String dims = existing == null
                ? ScoreDimPolicy.defaultDimsJson(newScore) : existing.getDims();
        String deductions = existing == null ? "[]" : existing.getDeductions();
        if (points.signum() < 0) {
            deductions = appendDeduction(deductions, eventType, points, ScoreTimes.isoInstant(now));
        }

        CreditScore row = new CreditScore();
        row.setSubjectType(subjectType.code());
        row.setSubjectId(subjectId);
        row.setScore(newScore);
        row.setDims(dims);
        row.setDeductions(deductions);
        row.setTrusted(existing != null && existing.isTrusted());
        row.setVersion(currentVersion + 1);
        row.setUpdatedSource(source);
        row.setUpdatedAt(now);
        // 既有行用版本锁（并发写 0 行 → DAO 翻译 3007）；首次建行 expectedVersion=0 退化为插入。
        creditScoreDao.saveScore(row, currentVersion);

        return new ScoreEventResult(
                ScoreSubjects.format(subjectType, subjectId),
                subjectType.code(),
                newScore,
                currentVersion + 1,
                ScoreTimes.isoInstant(now));
    }

    /**
     * 向 {@code deductions} JSON 数组追加一条扣分记录。
     *
     * <p>{@code at} 取本次事件的业务时间（ISO-8601 instant，同 CRED-13 的扣分明细输出口径）；
     * {@code appealable} 恒为 {@code true}（申诉复用 TICKET D-03）。既有条目原样保留，只追加不改写。</p>
     */
    private static String appendDeduction(String existingJson, String reason, BigDecimal points,
                                          String at) {
        ArrayNode array;
        if (existingJson == null || existingJson.isBlank()) {
            array = JSON.createArrayNode();
        } else {
            JsonNode root;
            try {
                root = JSON.readTree(existingJson);
            } catch (JsonProcessingException e) {
                throw malformedDeductions(existingJson);
            }
            if (root == null || !root.isArray()) {
                throw malformedDeductions(existingJson);
            }
            array = (ArrayNode) root;
        }
        ObjectNode deduction = JSON.createObjectNode();
        deduction.put("reason", reason);
        deduction.put("points", points);
        deduction.put("at", at);
        deduction.put("appealable", true);
        array.add(deduction);
        return array.toString();
    }

    /** 首次结果 → 幂等载荷（JSON 文本）；回放时不重新计算，保证同键返回首次快照。 */
    private static String toPayload(ScoreEventResult result) {
        try {
            return JSON.writeValueAsString(result);
        } catch (JsonProcessingException e) {
            throw new CredBusinessException(ErrorCode.INTERNAL_ERROR,
                    "评分事件幂等结果序列化失败（5000）：" + e.getMessage());
        }
    }

    /** 幂等载荷 → 首次结果。 */
    private static ScoreEventResult fromPayload(String payload) {
        JsonNode root;
        try {
            root = JSON.readTree(payload);
        } catch (JsonProcessingException e) {
            throw internal(payload);
        }
        if (root == null || !root.isObject()
                || !root.hasNonNull("subjectId")
                || !root.hasNonNull("subjectType")
                || !root.hasNonNull("score")
                || !root.get("score").isNumber()
                || !root.hasNonNull("version")
                || !root.hasNonNull("updatedAt")) {
            throw internal(payload);
        }
        return new ScoreEventResult(
                root.get("subjectId").asText(),
                root.get("subjectType").asText(),
                root.get("score").decimalValue(),
                root.get("version").asInt(),
                root.get("updatedAt").asText());
    }

    private static SubjectType subjectType(String raw) {
        if (raw == null || raw.isBlank()) {
            throw missing("subjectType");
        }
        return SubjectType.from(raw).orElseThrow(() -> new CredBusinessException(
                ErrorCode.PARAM_FORMAT, "未知的评分主体类型（1002）：" + raw));
    }

    private static BigDecimal requirePoints(BigDecimal points) {
        if (points == null) {
            throw missing("points");
        }
        return points;
    }

    private static String requireText(String value, String field) {
        if (value == null || value.isBlank()) {
            throw missing(field);
        }
        return value.trim();
    }

    private static CredBusinessException missing(String field) {
        return new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：" + field);
    }

    private static CredBusinessException malformedDeductions(String json) {
        return new CredBusinessException(ErrorCode.DB_ERROR,
                "扣分明细 JSON 解析失败（5001）：" + json);
    }

    private static CredBusinessException internal(String payload) {
        return new CredBusinessException(ErrorCode.INTERNAL_ERROR,
                "评分事件幂等结果解析失败（5000）：" + payload);
    }
}