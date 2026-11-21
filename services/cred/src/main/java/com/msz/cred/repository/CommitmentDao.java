package com.msz.cred.repository;

import com.msz.common.api.ErrorCode;
import com.msz.cred.pojo.entity.Commitment;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code commitment} 域 DAO。
 *
 * <p><b>状态机写用例（单 session 一次 commit）</b>：首次标注走 {@link CommitmentMapper#insert}；
 * 已有行时走 {@link CommitmentMapper#updateStatus} 的条件更新（当前状态写进 {@code WHERE}），
 * 未命中即 3007（状态冲突）且不提交——撤销原因与状态同一条 UPDATE 落库，不会半更新。</p>
 *
 * <p>读用例（一店一档聚合）每方法一 session。</p>
 */
public class CommitmentDao {

    private final SqlSessionFactory sessionFactory;

    public CommitmentDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 按商户读承诺标注（无标注返回 {@code null}）。 */
    public Commitment selectByMerchantId(long merchantId) {
        try (SqlSession session = sessionFactory.openSession()) {
            Commitment commitment = session.getMapper(CommitmentMapper.class)
                    .selectByMerchantId(merchantId);
            session.commit();
            return commitment;
        }
    }

    /**
     * 标注或撤销承诺（{@code COMMITTED ⇄ REVOKED}）。
     *
     * @param commitment     目标行（{@code merchantId}、{@code commitType}、{@code status} 必填；
     *                       撤销时 {@code reason} 必填）
     * @param expectedStatus 当前状态；{@code null} 表示首次标注（走 INSERT），非 null 表示状态迁移
     *                       （走带状态锁的 UPDATE）
     * @throws com.msz.cred.domain.support.CredBusinessException 状态迁移未命中（0 行）→ 3007
     */
    public void save(Commitment commitment, String expectedStatus) {
        Objects.requireNonNull(commitment, "commitment");
        try (SqlSession session = sessionFactory.openSession()) {
            CommitmentMapper mapper = session.getMapper(CommitmentMapper.class);
            if (expectedStatus == null) {
                mapper.insert(commitment);
            } else {
                int rows = mapper.updateStatus(commitment.getMerchantId(), expectedStatus,
                        commitment.getStatus(), commitment.getReason(), commitment.getUpdatedAt());
                CredDaoSupport.requireRowsAffected(
                        rows, ErrorCode.STATUS_NOT_ALLOWED, "承诺标注状态已变更，本次迁移不成立（3007）");
            }
            session.commit();
        }
    }
}