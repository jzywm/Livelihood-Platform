package com.msz.trade.repository;

import java.util.Objects;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code scheduled_task_lease} 的 DAO（design D4）：<b>一方法一条 SQL、一次一个会话</b>，
 * 与其它 {@code *Dao} 同构；「抢租约」的编排在 {@code infrastructure/schedule/JdbcTaskLease}
 * （它按父裁决 G5 用「条件更新 + 必要插入 + 回读」三步判定，这里只提供原语）。
 *
 * <p><b>为什么插入要吞主键冲突</b>：首次抢占是「行不存在才插」，两个实例同时看到「行不存在」
 * 时会有一个撞 {@code PRIMARY KEY(task_name)}。这不是错误，而是「别人先抢到了」，
 * 处理成「插入 0 行」，由调用方回读 {@link #heldBy} 得到结论。吞掉的<b>只有</b>主键冲突，
 * 其它错误（连接断开、表不存在）照样抛出，避免把「库不可用」伪装成「没抢到」而静默停摆。</p>
 *
 * <p><b>表不分片</b>：方法都不带 {@code createdAt}、不经过月表拦截器；{@code task_name} 是唯一
 * 业务键，全部是主键点查/点删。</p>
 */
public class ScheduledTaskLeaseDao {

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory 5 表共享的 MyBatis 工厂（本表不分片，与订单月表共用同一工厂）
     */
    public ScheduledTaskLeaseDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 接管/续租（条件更新，过期或自持才覆盖）。
     *
     * @return 影响行数（仅用于诊断，判定走 {@link #heldBy}）
     */
    public int takeOver(String taskName, String holder, long leaseMicros) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ScheduledTaskLeaseMapper.class)
                    .takeOver(taskName, holder, leaseMicros);
            session.commit();
            return rows;
        }
    }

    /**
     * 行不存在时插入一行；主键冲突（并发下别人刚插入）视为「插入 0 行」，其它异常照抛。
     *
     * @return 影响行数（1 = 插入成功；0 = 已存在）
     */
    public int insertIfAbsent(String taskName, String holder, long leaseMicros) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ScheduledTaskLeaseMapper.class)
                    .insert(taskName, holder, leaseMicros);
            session.commit();
            return rows;
        } catch (PersistenceException e) {
            if (isPrimaryKeyConflict(e)) {
                return 0;
            }
            throw e;
        }
    }

    /** 该任务是否已有租约行（不论是否过期）。 */
    public boolean exists(String taskName) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(ScheduledTaskLeaseMapper.class).countByTaskName(taskName) > 0;
        }
    }

    /**
     * 租约此刻是否由 {@code holder} 持有（行存在 + holder = 自己 + 未过期）。
     *
     * @return {@code true} = 抢到租约
     */
    public boolean heldBy(String taskName, String holder) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(ScheduledTaskLeaseMapper.class).countHeld(taskName, holder) > 0;
        }
    }

    /**
     * 释放自己的租约（只删 {@code holder = 自己} 的行）。
     *
     * @return 影响行数（1 = 已释放；0 = 本就不持有/已被接管）
     */
    public int release(String taskName, String holder) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(ScheduledTaskLeaseMapper.class).release(taskName, holder);
            session.commit();
            return rows;
        }
    }

    /**
     * 判定「主键冲突」：走 cause 链找 {@code SQLIntegrityConstraintViolationException}，
     * 消息含 {@code PRIMARY}（MySQL 1062 的消息形如 {@code Duplicate entry '...' for key 'PRIMARY'}）。
     *
     * <p>只认主键：{@code task_name} 是唯一约束（不另建 uk），命中别的约束说明表结构与 V2 不一致，
     * 必须按 500 暴露而不是当成「别人先抢到」。</p>
     */
    static boolean isPrimaryKeyConflict(Throwable error) {
        Throwable current = error;
        int depth = 0;
        while (current != null && depth < 8) {
            if (current instanceof java.sql.SQLIntegrityConstraintViolationException violation) {
                String message = violation.getMessage();
                return message != null && message.contains("PRIMARY");
            }
            current = current.getCause();
            depth++;
        }
        return false;
    }
}