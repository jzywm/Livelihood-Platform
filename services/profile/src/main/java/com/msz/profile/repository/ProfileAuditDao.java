package com.msz.profile.repository;

import com.msz.profile.pojo.entity.ProfileAudit;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code profile_audit} 域 DAO：包装手工装配的 {@link SqlSessionFactory}，持有会话边界。
 *
 * <p><b>只增不改</b>：只暴露 {@link #insert} / {@link #selectPage} / {@link #countByAccountId}，
 * 不提供 UPDATE / DELETE（{@code er.md} §3 / §7.3；spec「审计记录不可修改」）。</p>
 *
 * <p><b>非 final</b>：与 CRED 的 {@code XxxDao} 一致，便于测试替身继承。</p>
 */
public class ProfileAuditDao {

    private final SqlSessionFactory sessionFactory;

    public ProfileAuditDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 追加一条审计（唯一写路径）。 */
    public int insert(ProfileAudit profileAudit) {
        Objects.requireNonNull(profileAudit, "profileAudit");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileAuditMapper.class).insert(profileAudit);
            session.commit();
            return rows;
        }
    }

    /** 按账户分页查询（created_at 倒序；offset 从 0 开始，limit 由调用方夹紧）。 */
    public List<ProfileAudit> selectPage(long accountId, long offset, int limit) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<ProfileAudit> list = session.getMapper(ProfileAuditMapper.class)
                    .selectPage(accountId, offset, limit);
            session.commit();
            return list;
        }
    }

    /** 按账户统计审计总条数（分页 total）。 */
    public long countByAccountId(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            long total = session.getMapper(ProfileAuditMapper.class).countByAccountId(accountId);
            session.commit();
            return total;
        }
    }
}