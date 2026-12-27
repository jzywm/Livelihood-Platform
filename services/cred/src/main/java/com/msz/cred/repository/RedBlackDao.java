package com.msz.cred.repository;

import com.msz.cred.pojo.entity.RedBlack;
import com.msz.cred.pojo.bo.RedBlackPageRow;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code redblack} 域 DAO（红黑榜脱敏公示，`er.md` §6.8 / §7.8）。
 *
 * <p><b>榜单刷新（design D8 每日 02:00 刷新，写用例单 session 一次 commit）</b>：
 * {@link #refresh} 在同一 session 内先落榜（删除该主体榜单行）再按 {@code uk_subject} 幂等覆盖上榜
 * （已上榜主体改榜/改分不新增行），最后只 {@code commit()} 一次——一次刷新要么整批可见、
 * 要么整批不可见，不会留下「新榜已写、旧榜未删」的双榜中间态。</p>
 *
 * <p>阈值判定与脱敏在应用层/领域层完成，本层只接收已计算好的目标快照（不写 85/60 常量）。</p>
 */
public class RedBlackDao {

    private final SqlSessionFactory sessionFactory;

    public RedBlackDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 红黑榜分页（CRED-14）。
     *
     * @param subjectType 主体类型（null = 不过滤）
     * @param listType    红/黑榜（null = 不过滤）
     * @param category    品类（null = 不过滤）
     */
    public List<RedBlack> selectPage(String subjectType, String listType, String category,
                                     int offset, int limit) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            List<RedBlack> rows = session.getMapper(RedBlackMapper.class)
                    .selectPage(subjectType, listType, category, offset, limit);
            return rows;
        }
    }

    /**
     * 红黑榜分页 + 总数（一次窗口函数查询；仅空页时回退 {@link #count}）。
     */
    public List<RedBlackPageRow> selectPageWithTotal(String subjectType, String listType, String category,
                                                     int offset, int limit) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            return session.getMapper(RedBlackMapper.class)
                    .selectPageWithTotal(subjectType, listType, category, offset, limit);
        }
    }

    /** 与 {@link #selectPage} 同条件的总数。 */
    public long count(String subjectType, String listType, String category) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            long total = session.getMapper(RedBlackMapper.class)
                    .count(subjectType, listType, category);
            return total;
        }
    }

    /**
     * 应用一次榜单刷新：落榜删除 + 上榜幂等覆盖，一个 session 一次 commit。
     *
     * <p>两个集合应互斥（同一主体不会既上榜又落榜）；实现上先删后写，因此即使调用方给了重叠输入，
     * 终态仍是「在上榜集合里」。</p>
     *
     * @param upserts  上榜/改榜快照（含已脱敏 name/reason）
     * @param removals 落榜主体（只读 {@code subjectType} 与 {@code subjectId}）
     */
    public void refresh(List<RedBlack> upserts, List<RedBlack> removals) {
        Objects.requireNonNull(upserts, "upserts");
        Objects.requireNonNull(removals, "removals");
        try (SqlSession session = sessionFactory.openSession()) {
            RedBlackMapper mapper = session.getMapper(RedBlackMapper.class);
            for (RedBlack removal : removals) {
                mapper.deleteBySubject(removal.getSubjectType(), removal.getSubjectId());
            }
            for (RedBlack upsert : upserts) {
                mapper.upsert(upsert);
            }
            session.commit();
        }
    }
}
