package com.msz.profile.repository;

import com.msz.profile.pojo.entity.Profile;
import java.time.LocalDateTime;
import java.util.Objects;
import java.util.function.Consumer;
import java.util.function.Function;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code profile} 域 DAO：包装手工装配的 {@link SqlSessionFactory}，持有会话与事务边界。
 *
 * <p><b>会话口径（design D5）</b>：读用例每方法一个 session（{@code openSession → getMapper →
 * 执行 → commit → close}，与 CRED 同口径）；画像变更与审计写入需要原子性时，用
 * {@link #inTransaction} / {@link #runInTransaction} 把三张表的写操作放进同一个 session，
 * 只在全部成功后 {@code commit()} 一次——中途抛异常时 {@code try-with-resources} 的
 * {@code close()} 不提交即回滚，不留「操作成功但无审计」的半成品。</p>
 *
 * <p><b>非 final</b>：与 CRED 的 {@code XxxDao} 一致，便于测试替身继承（接口形态会违反
 * G-07「repository/ 下接口名以 Mapper 结尾」）。</p>
 */
public class ProfileDao {

    private final SqlSessionFactory sessionFactory;

    public ProfileDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 按账户点查画像（唯一查询口径；无画像返回 null）。 */
    public Profile selectByAccountId(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            Profile profile = session.getMapper(ProfileMapper.class).selectByAccountId(accountId);
            session.commit();
            return profile;
        }
    }

    /**
     * 建档插入（幂等）。
     *
     * <p>重复建档不新增、不改写既有行；返回值是 MySQL 受影响/匹配行数，受 Connector/J
     * {@code CLIENT_FOUND_ROWS} 口径影响，<b>不能</b>用来判断「是否新插入」——判断一律回读
     * {@link #selectByAccountId}。</p>
     */
    public int insert(Profile profile) {
        Objects.requireNonNull(profile, "profile");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileMapper.class).insert(profile);
            session.commit();
            return rows;
        }
    }

    /** 标签重算 / 主动完善：更新 tags / interests / occupation / city 与 updated_at。 */
    public int updateProfile(Profile profile) {
        Objects.requireNonNull(profile, "profile");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileMapper.class).updateProfile(profile);
            session.commit();
            return rows;
        }
    }

    /** 来源与授权状态快照：刷新 sources 与 updated_at。 */
    public int updateSources(long accountId, String sources, LocalDateTime updatedAt) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileMapper.class)
                    .updateSources(accountId, sources, updatedAt);
            session.commit();
            return rows;
        }
    }

    /** 四权-关闭/重新开启个性化：auth_status 切 ENABLED / DISABLED。 */
    public int updateAuthStatus(long accountId, String authStatus, LocalDateTime updatedAt) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileMapper.class)
                    .updateAuthStatus(accountId, authStatus, updatedAt);
            session.commit();
            return rows;
        }
    }

    /** 四权-删除画像：软关闭 + 30 天清理期限（不物理删除）。 */
    public int softDelete(long accountId, LocalDateTime deletedAt,
                          LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ProfileMapper.class)
                    .softDelete(accountId, deletedAt, cleanupDeadline, updatedAt);
            session.commit();
            return rows;
        }
    }

    /**
     * 在同一事务内执行多表写操作并返回结果（design D5：审计与状态变更同事务）。
     *
     * <p>事务内的表：{@code profile} / {@code profile_auth} / {@code profile_audit} +
     * {@code profile_habit} / {@code profile_habit_factor}（习惯两张表用于任务 4.3 的联动写入）。</p>
     *
     * @param work 事务体；返回 null 表示无返回值
     * @return {@code work} 的返回值
     */
    public <T> T inTransaction(Function<ProfileMappers, T> work) {
        Objects.requireNonNull(work, "work");
        try (SqlSession session = sessionFactory.openSession()) {
            T result = work.apply(mappersOf(session));
            session.commit();
            return result;
        }
    }

    /** 同 {@link #inTransaction} 的无返回值便捷形态。 */
    public void runInTransaction(Consumer<ProfileMappers> work) {
        Objects.requireNonNull(work, "work");
        inTransaction(mappers -> {
            work.accept(mappers);
            return null;
        });
    }

    /**
     * 同一 session 内的表 Mapper 视图：画像三表 + 习惯两表。
     *
     * <p>习惯两表也在这里取，是为了让「删除画像联动习惯」「关闭个性化停用习惯」与画像状态变更、
     * 审计写入共用同一个事务（任务 4.3 / R6：同一事务、同一时间戳来源）。</p>
     */
    private static ProfileMappers mappersOf(SqlSession session) {
        return new ProfileMappers(
                session.getMapper(ProfileMapper.class),
                session.getMapper(ProfileAuthMapper.class),
                session.getMapper(ProfileAuditMapper.class),
                session.getMapper(ProfileHabitMapper.class),
                session.getMapper(ProfileHabitFactorMapper.class));
    }
}