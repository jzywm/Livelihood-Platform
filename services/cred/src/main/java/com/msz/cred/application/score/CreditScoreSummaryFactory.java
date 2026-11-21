package com.msz.cred.application.score;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.domain.service.ScoreDimPolicy.DimValue;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.bo.ScoreDeductionItem;
import com.msz.cred.pojo.bo.ScoreDimItem;
import com.msz.cred.pojo.entity.CreditScore;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/**
 * {@code credit_score} 行 → 应用层结果（CRED-12 / CRED-13 共用，避免两处口径分叉）。
 *
 * <p><b>dims</b>：JSON 解析在 {@link ScoreDimPolicy}（域层纯函数）；库内 {@code dims} 为空表示尚未写入
 * （首次建行前），此时按 design D7 的兜底口径给出两维（分数取当前总分）。</p>
 *
 * <p><b>deductions</b>：JSON 文本 {@code [{reason, points, at, appealable}]}，用 Jackson 解析；
 * 解析失败按 <b>5001</b> 抛出（design 风险项「解析失败必须按 5001 处理而不是静默丢字段」）。
 * {@code appealable} 缺省视为 {@code true}——扣分明细的语义即可申诉（openapi {@code ScoreDeduction}
 * 描述「是否可申诉（申诉复用 TICKET D-03）」）。</p>
 *
 * <p>本类是应用层私有静态工具，无状态；只被 {@code application/score} 使用。</p>
 */
final class CreditScoreSummaryFactory {

    private static final ObjectMapper JSON = new ObjectMapper();

    private CreditScoreSummaryFactory() {
    }

    /**
     * 行 → 查询结果（含扣分明细；CRED-12 的响应层只取前五个字段）。
     *
     * @param row {@code credit_score} 行（不得为 null）
     * @return 应用层结果
     * @throws CredBusinessException {@code dims} / {@code deductions} 解析失败（5001）
     */
    static CreditScoreSummary of(CreditScore row) {
        if (row == null) {
            throw new IllegalArgumentException("row 不得为 null");
        }
        SubjectType type = SubjectType.from(row.getSubjectType()).orElse(null);
        return new CreditScoreSummary(
                ScoreSubjects.format(type, row.getSubjectId()),
                row.getSubjectType(),
                row.getScore(),
                dims(row),
                deductions(row.getDeductions()),
                ScoreTimes.isoInstant(row.getUpdatedAt()));
    }

    /** 维度构成：优先取库内 JSON，未写入时按 design D7 兜底两维。 */
    private static List<ScoreDimItem> dims(CreditScore row) {
        List<DimValue> parsed = ScoreDimPolicy.parseDims(row.getDims());
        if (parsed.isEmpty()) {
            if (row.getScore() == null) {
                return List.of();
            }
            parsed = ScoreDimPolicy.twoDims(row.getScore());
        }
        List<ScoreDimItem> items = new ArrayList<>(parsed.size());
        for (DimValue dim : parsed) {
            items.add(new ScoreDimItem(dim.name(), dim.weight(), dim.score()));
        }
        return List.copyOf(items);
    }

    /** 扣分明细：{@code null} / 空白 / {@code []} → 空列表；结构非法 → 5001。 */
    static List<ScoreDeductionItem> deductions(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        JsonNode root;
        try {
            root = JSON.readTree(json);
        } catch (JsonProcessingException e) {
            throw malformed(json);
        }
        if (!root.isArray()) {
            throw malformed(json);
        }
        List<ScoreDeductionItem> items = new ArrayList<>();
        for (JsonNode node : root) {
            BigDecimal points = node.hasNonNull("points") ? node.get("points").decimalValue() : null;
            String reason = node.hasNonNull("reason") ? node.get("reason").asText() : null;
            String at = node.hasNonNull("at") ? node.get("at").asText() : null;
            boolean appealable = !node.hasNonNull("appealable") || node.get("appealable").asBoolean();
            items.add(new ScoreDeductionItem(reason, points, at, appealable));
        }
        return List.copyOf(items);
    }

    private static CredBusinessException malformed(String json) {
        return new CredBusinessException(ErrorCode.DB_ERROR, "扣分明细 JSON 解析失败（5001）：" + json);
    }
}