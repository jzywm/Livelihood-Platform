package com.msz.cred.repository;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.entity.CreditScore;
import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code credit_score} 域 DAO（信用分唯一权威存储，`er.md` §6.7 / §7.7）。
 *
 * <p><b>评分事件 / 供应商回写的写用例（design D3）</b>：一个 session 内写 {@code credit_score}，
 * 主体为商户时在同一 session 刷新 {@code merchant_archive.credit_score} 公示快照
 * （`er.md` §7.2「随评分事件刷新」），最后只 {@code commit()} 一次。</p>
 *
 * <p><b>两种写口径</b>：</p>
 * <ul>
 *   <li>{@code expectedVersion == null}：幂等覆盖（{@code ON DUPLICATE KEY UPDATE}，version 自增）——
 *       供应商回写「重复回写不新增主体行」用此口径；</li>
 *   <li>{@code expectedVersion != null}：版本锁更新，0 行且主体已存在 → 3007（不提交）；
 *       主体不存在（首次事件）→ 退化为插入。</li>
 * </ul>
 *
 * <p>本层不重算维度（design D7），{@code dims} 由调用方原样传入。</p>
 */
public class CreditScoreDao {

    private final SqlSessionFactory sessionFactory;

    public CreditScoreDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 按联合主键点查（不存在返回 {@code null} → 应用层 3006）。 */
    public CreditScore select(String subjectType, long subjectId) {
        try (SqlSession session = sessionFactory.openSession()) {
            CreditScore score = session.getMapper(CreditScoreMapper.class)
                    .selectBySubject(subjectType, subjectId);
            session.commit();
            return score;
        }
    }

    /**
     * 红黑榜刷新候选扫描（{@code score >= 红榜阈值} 或 {@code score < 黑榜阈值}）。
     *
     * @param redThreshold   红榜阈值（定档 85，由 domain 策略提供）
     * @param blackThreshold 黑榜阈值（定档 60，由 domain 策略提供）
     */
    public List<CreditScore> selectByScoreBands(BigDecimal redThreshold, BigDecimal blackThreshold) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<CreditScore> rows = session.getMapper(CreditScoreMapper.class)
                    .selectByScoreBands(redThreshold, blackThreshold);
            session.commit();
            return rows;
        }
    }

    /**
     * 写入信用分并同步商户公示快照（评分事件 / 供应商回写，单 session 一次 commit）。
     *
     * @param score           目标行（联合主键 + 新分值 + 维度 + 扣分明细 + 来源 + 时间）
     * @param expectedVersion 版本锁期望值；{@code null} 表示幂等覆盖（供应商回写/首次建行）
     * @throws CredBusinessException 版本锁未命中且主体已存在（0 行）→ 3007
     */
    public void saveScore(CreditScore score, Integer expectedVersion) {
        Objects.requireNonNull(score, "score");
        try (SqlSession session = sessionFactory.openSession()) {
            CreditScoreMapper mapper = session.getMapper(CreditScoreMapper.class);
            if (expectedVersion == null) {
                mapper.upsert(score);
            } else {
                int rows = mapper.updateWithVersion(score, expectedVersion);
                if (rows == 0) {
                    if (mapper.selectBySubject(score.getSubjectType(), score.getSubjectId()) != null) {
                        throw new CredBusinessException(
                                ErrorCode.STATUS_NOT_ALLOWED, "信用分已被并发更新，本次写入不成立（3007）");
                    }
                    // 主体首次写入：版本锁无行可命中，退化为幂等插入（version 由入参给出）。
                    mapper.upsert(score);
                }
            }
            if (SubjectType.MERCHANT.code().equals(score.getSubjectType())) {
                session.getMapper(MerchantArchiveMapper.class).updateCreditScore(
                        score.getSubjectId(), score.getScore(), score.getUpdatedAt());
            }
            session.commit();
        }
    }
}