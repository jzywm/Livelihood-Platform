package com.msz.cred.repository;

import com.msz.cred.pojo.entity.CreditScore;
import java.math.BigDecimal;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code credit_score} 表注解式 Mapper（`er.md` §6.7 / §7.7，信用分唯一权威存储、不分片）。
 *
 * <p><b>联合主键</b>：{@code (subject_type, subject_id)}，实体没有代理 id（`er.md` §5.4）；
 * 每主体一行，{@code uk(subject_type, subject_id)} 由主键满足。{@code SUPPLIER} 引用 TRACE
 * {@code supplier_id}，本服务不重新发号。</p>
 *
 * <p><b>幂等覆盖 vs 乐观锁</b>：</p>
 * <ul>
 *   <li>{@link #upsert} 按联合主键 {@code ON DUPLICATE KEY UPDATE}，重复回写只覆盖不新增行
 *       （供应商信用分回写 / 评分事件首次建行）；</li>
 *   <li>{@link #updateWithVersion} 把 {@code version} 写进 {@code WHERE}：评分事件并发写时
 *       后到者命中 0 行，DAO 翻译 3007（`er.md` §7.7「version 乐观锁防并发写覆盖」）。</li>
 * </ul>
 *
 * <p><b>JSON 列</b>：{@code dims} / {@code deductions} 以 {@link String} 承载 JSON 文本；
 * 本层不重算维度（design D7：维度公式未定档）。</p>
 */
public interface CreditScoreMapper {

    /**
     * 按联合主键幂等写入：不存在则插入，存在则覆盖分值/维度/扣分明细/放心标识并自增 version。
     *
     * @return 1 = 新增；2 = 覆盖既有行；0 = 值完全未变（极少见）
     */
    @Insert("INSERT INTO credit_score (subject_type, subject_id, score, dims, deductions, trusted, "
            + "version, updated_source, updated_at) VALUES (#{subjectType}, #{subjectId}, #{score}, "
            + "#{dims}, #{deductions}, #{trusted}, #{version}, #{updatedSource}, #{updatedAt}) "
            + "ON DUPLICATE KEY UPDATE score = VALUES(score), dims = VALUES(dims), "
            + "deductions = VALUES(deductions), trusted = VALUES(trusted), version = version + 1, "
            + "updated_source = VALUES(updated_source), updated_at = VALUES(updated_at)")
    int upsert(CreditScore creditScore);

    /**
     * 评分事件的版本锁更新：{@code version} 必须仍等于调用方读到的快照值。
     *
     * @return 1 = 更新成功；0 = 版本已过期（DAO 翻译 3007）
     */
    @Update("UPDATE credit_score SET score = #{row.score}, dims = #{row.dims}, "
            + "deductions = #{row.deductions}, trusted = #{row.trusted}, version = version + 1, "
            + "updated_source = #{row.updatedSource}, updated_at = #{row.updatedAt} "
            + "WHERE subject_type = #{row.subjectType} AND subject_id = #{row.subjectId} "
            + "AND version = #{expectedVersion}")
    int updateWithVersion(@Param("row") CreditScore creditScore,
                          @Param("expectedVersion") int expectedVersion);

    /** 按联合主键点查（信用分查询 / 我的信用分；不存在返回 {@code null} → 应用层 3006）。 */
    @Select("SELECT subject_type, subject_id, score, dims, deductions, trusted, version, updated_source, "
            + "updated_at FROM credit_score WHERE subject_type = #{subjectType} "
            + "AND subject_id = #{subjectId}")
    CreditScore selectBySubject(@Param("subjectType") String subjectType,
                                @Param("subjectId") long subjectId);

    /**
     * 红黑榜刷新扫描：按信用分阈值取候选（单表，不 JOIN）。
     *
     * <p>阈值由 domain 策略给出并入参，本层不写 85/60 常量（`er.md` §5.7 已定档的业务值
     * 属 domain/service）。</p>
     *
     * @param redThreshold   红榜阈值（信用分 ≥ 该值入红榜，定档 85）
     * @param blackThreshold 黑榜阈值（信用分 < 该值入黑榜，定档 60）
     */
    @Select("SELECT subject_type, subject_id, score, dims, deductions, trusted, version, updated_source, "
            + "updated_at FROM credit_score WHERE score >= #{redThreshold} OR score < #{blackThreshold} "
            + "ORDER BY subject_type ASC, subject_id ASC")
    List<CreditScore> selectByScoreBands(@Param("redThreshold") BigDecimal redThreshold,
                                         @Param("blackThreshold") BigDecimal blackThreshold);
}
