package com.msz.profile.repository;

import com.msz.profile.pojo.entity.ProfileAuth;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code profile_auth} 域 DAO：包装手工装配的 {@link SqlSessionFactory}，持有会话与事务边界。
 *
 * <p>一行一（账户 × 数据源）幂等复用：{@link #insert} 返回 0 表示唯一键已存在，调用方改走
 * {@link #updateAuthorization}（授权/撤回复用原行，不新增、不删行）。</p>
 *
 * <p><b>非 final</b>：与 CRED 的 {@code XxxDao} 一致，便于测试替身继承。</p>
 */
public class ProfileAuthDao {

    private final SqlSessionFactory sessionFactory;

    public ProfileAuthDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 按（账户 × 数据源）点查授权记录。 */
    public ProfileAuth selectByAccountAndSource(long accountId, String sourceType) {
        try (SqlSession session = sessionFactory.openSession()) {
            ProfileAuth auth = session.getMapper(ProfileAuthMapper.class)
                    .selectByAccountAndSource(accountId, sourceType);
            session.commit();
            return auth;
        }
    }

    /** 按账户列全部授权记录（六类来源当前状态）。 */
    public List<ProfileAuth> selectByAccountId(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<ProfileAuth> list = session.getMapper(ProfileAuthMapper.class)
                    .selectByAccountId(accountId);
            session.commit();
            return list;
        }
    }

    /**
     * 首次授权插入（幂等）。
     *
     * <p>（账户 × 数据源）已存在时不新增、不改写既有行；返回值不能作为存在性判据，判断请回读
     * {@link #selectByAccountAndSource}。</p>
     */
    public int insert(ProfileAuth profileAuth) {
        Objects.requireNonNull(profileAuth, "profileAuth");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileAuthMapper.class).insert(profileAuth);
            session.commit();
            return rows;
        }
    }

    /** 切换该来源的授权状态并留痕 revoked_at / updated_at。 */
    public int updateAuthorization(long accountId, String sourceType, boolean authorized,
                                   LocalDateTime revokedAt, LocalDateTime updatedAt) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileAuthMapper.class)
                    .updateAuthorization(accountId, sourceType, authorized, revokedAt, updatedAt);
            session.commit();
            return rows;
        }
    }
}