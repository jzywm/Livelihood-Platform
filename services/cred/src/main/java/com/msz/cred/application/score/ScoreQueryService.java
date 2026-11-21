package com.msz.cred.application.score;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.repository.CreditScoreDao;
import java.util.Objects;

/**
 * 信用分构成查询用例（CRED-12：{@code GET /cred/scores/{subjectId}}）。
 *
 * <p><b>主体定位（design D4）</b>：</p>
 * <ul>
 *   <li>{@code m_} 前缀 → 只查 {@code subject_type=MERCHANT}；</li>
 *   <li>{@code p_} 前缀 → 只查 {@code subject_type=PERSON}；</li>
 *   <li>纯数字 → 按 {@code credit_score.subject_type} 的<b>实际行</b>逐个主体类型定位
 *       （MERCHANT → PERSON → SUPPLIER，顺序固定，结果确定）。</li>
 * </ul>
 *
 * <p>三类都查不到 → <b>3006</b>（spec「主体不存在返回 3006」/ openapi description「对象不存在 → 3006」），
 * 不新增错误码（design D13）。</p>
 *
 * <p>返回 {@code score} / {@code dims} / {@code updatedAt}（+ 主体标识）；<b>不</b>返回扣分明细
 * （那是 CRED-13 的语义）。本类不含 SQL、不含 Web 类型（G-05）。</p>
 */
public class ScoreQueryService {

    private final CreditScoreDao creditScoreDao;

    public ScoreQueryService(CreditScoreDao creditScoreDao) {
        this.creditScoreDao = Objects.requireNonNull(creditScoreDao, "creditScoreDao");
    }

    /**
     * 按主体号查询信用分构成。
     *
     * @param subjectNo 契约路径入参（{@code m_} / {@code p_} 前缀或纯数字）
     * @return 信用分结果
     * @throws CredBusinessException 主体号非法（1002）；主体不存在（3006）
     */
    public CreditScoreSummary query(String subjectNo) {
        long subjectId = ScoreSubjects.parseId(subjectNo);
        SubjectType prefixType = ScoreSubjects.prefixTypeOf(subjectNo);
        CreditScore located = prefixType == null
                ? locateByActualType(subjectId)
                : creditScoreDao.select(prefixType.code(), subjectId);
        if (located == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "信用分主体不存在（3006）：" + subjectNo);
        }
        return CreditScoreSummaryFactory.of(located);
    }

    /** 纯数字入参：逐个主体类型点查，命中即返回（{@code subject_type} 是类型权威）。 */
    private CreditScore locateByActualType(long subjectId) {
        for (SubjectType type : SubjectType.values()) {
            CreditScore row = creditScoreDao.select(type.code(), subjectId);
            if (row != null) {
                return row;
            }
        }
        return null;
    }
}