package com.msz.cred.repository;

import com.msz.cred.pojo.entity.RedBlack;
import com.msz.cred.pojo.bo.RedBlackPageRow;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code redblack} 表注解式 Mapper（`er.md` §6.8 / §7.8，红黑榜脱敏公示、不分片）。
 *
 * <p><b>同主体至多一榜</b>：{@code uk_subject(subject_type, subject_id)} 唯一；刷新按该唯一键
 * {@code ON DUPLICATE KEY UPDATE}——已上榜主体改榜/改分只覆盖，不新增行。</p>
 *
 * <p><b>脱敏快照</b>：{@code name} / {@code reason} 由调用方传入已脱敏文本（R-03），本层不做脱敏。</p>
 *
 * <p><b>契约口径</b>：{@code P-19} 不实现排队/分流字段，查询只按 {@code subjectType / listType /
 * category} 组合筛选与分页。</p>
 */
public interface RedBlackMapper {

    /**
     * 刷新时按 {@code uk_subject} 幂等覆盖：已上榜则改榜/改分/改原因，未上榜则插入。
     *
     * @return 1 = 新增；2 = 覆盖既有行
     */
    @Insert("INSERT INTO redblack (redblack_id, subject_type, subject_id, name, list_type, score, "
            + "reason, category, effective_at, updated_at) VALUES (#{redblackId}, #{subjectType}, "
            + "#{subjectId}, #{name}, #{listType}, #{score}, #{reason}, #{category}, #{effectiveAt}, "
            + "#{updatedAt}) ON DUPLICATE KEY UPDATE name = VALUES(name), list_type = VALUES(list_type), "
            + "score = VALUES(score), reason = VALUES(reason), category = VALUES(category), "
            + "effective_at = VALUES(effective_at), updated_at = VALUES(updated_at)")
    int upsert(RedBlack redBlack);

    /** 落榜：删除该主体的榜单行（同主体至多一条，故按唯一键删）。 */
    @Delete("DELETE FROM redblack WHERE subject_type = #{subjectType} AND subject_id = #{subjectId}")
    int deleteBySubject(@Param("subjectType") String subjectType, @Param("subjectId") long subjectId);

    /**
     * 红黑榜分页（CRED-14）：主体类型 / 榜单类型 / 品类组合筛选，按生效时间倒序 + 主键倒序稳定排序。
     *
     * @param subjectType 主体类型（null = 不过滤）
     * @param listType    红/黑榜（null = 不过滤）
     * @param category    品类（null = 不过滤）
     */
    @Select("SELECT redblack_id, subject_type, subject_id, name, list_type, score, reason, category, "
            + "effective_at, updated_at FROM redblack "
            + "WHERE (#{subjectType} IS NULL OR subject_type = #{subjectType}) "
            + "AND (#{listType} IS NULL OR list_type = #{listType}) "
            + "AND (#{category} IS NULL OR category = #{category}) "
            + "ORDER BY effective_at DESC, redblack_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<RedBlack> selectPage(@Param("subjectType") String subjectType,
                              @Param("listType") String listType,
                              @Param("category") String category,
                              @Param("offset") int offset,
                              @Param("limit") int limit);

    /**
     * 红黑榜分页并携带同条件总数：{@code COUNT(*) OVER()} 一次查询同时给出分页行与 total。
     *
     * <p>排序与筛选口径与 {@link #selectPage} 完全一致；空页时窗口函数无行可返回，由调用方回退
     * {@link #count}。</p>
     */
    @Select("SELECT redblack_id, subject_type, subject_id, name, list_type, score, reason, category, "
            + "effective_at, updated_at, COUNT(*) OVER() AS total_count FROM redblack "
            + "WHERE (#{subjectType} IS NULL OR subject_type = #{subjectType}) "
            + "AND (#{listType} IS NULL OR list_type = #{listType}) "
            + "AND (#{category} IS NULL OR category = #{category}) "
            + "ORDER BY effective_at DESC, redblack_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<RedBlackPageRow> selectPageWithTotal(@Param("subjectType") String subjectType,
                                              @Param("listType") String listType,
                                              @Param("category") String category,
                                              @Param("offset") int offset,
                                              @Param("limit") int limit);

    /** 与 {@link #selectPage} 同条件的总数。 */
    @Select("SELECT COUNT(*) FROM redblack "
            + "WHERE (#{subjectType} IS NULL OR subject_type = #{subjectType}) "
            + "AND (#{listType} IS NULL OR list_type = #{listType}) "
            + "AND (#{category} IS NULL OR category = #{category})")
    long count(@Param("subjectType") String subjectType,
               @Param("listType") String listType,
               @Param("category") String category);
}
