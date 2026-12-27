package com.msz.cred.repository;

import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.bo.MerchantArchivePageRow;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code merchant_archive} 表注解式 Mapper（`er.md` §6.2 / §7.2，1:1 随商户、不分片）。
 *
 * <p><b>本表无密文列</b>：它是脱敏公示快照（R-03），JSON 列（{@code license_json} /
 * {@code punishments} / {@code inspections} / {@code anomaly_tags}）按 {@link String} 往返
 * （design「JSON 列按字符串往返」）。</p>
 *
 * <p><b>两个读模型快照列</b>：{@code credit_score} 随评分事件刷新（见 {@link #updateCreditScore}）、
 * {@code price_version} 随价目表新版本刷新（见 {@link #advancePriceVersion}）；权威分别在
 * {@code credit_score} / {@code price_list} 表（`er.md` §7.2）。</p>
 *
 * <p><b>找好店列表（CRED-02）</b>：契约 {@code MerchantListItem} 需要的
 * {@code merchantId/name/category/creditScore/reviewRate/complaintRate} 全在本表，
 * 故分页查询单表完成，不需要跨表 JOIN。</p>
 */
public interface MerchantArchiveMapper {

    /** 入驻时随 merchant 一并建档（12 列逐列对齐 `er.md` §6.2）。 */
    @Insert("INSERT INTO merchant_archive (merchant_id, name, category, license_json, punishments, "
            + "inspections, complaint_rate, review_rate, credit_score, anomaly_tags, price_version, updated_at) "
            + "VALUES (#{merchantId}, #{name}, #{category}, #{licenseJson}, #{punishments}, #{inspections}, "
            + "#{complaintRate}, #{reviewRate}, #{creditScore}, #{anomalyTags}, #{priceVersion}, #{updatedAt})")
    int insert(MerchantArchive archive);

    /** 按主键点查（一店一档聚合）。 */
    @Select("SELECT merchant_id, name, category, license_json, punishments, inspections, complaint_rate, "
            + "review_rate, credit_score, anomaly_tags, price_version, updated_at "
            + "FROM merchant_archive WHERE merchant_id = #{merchantId}")
    MerchantArchive selectById(@Param("merchantId") long merchantId);

    /**
     * 找好店分页（CRED-02）：品类 / 关键词 / 信用分下限组合筛选，按信用分降序 + 主键升序稳定排序。
     *
     * <p>关键词由调用方转成 {@code LIKE} 模式串（如 {@code %饭馆%}）后传入，本层不拼 SQL；
     * {@code P-18} 口径不实现商品卡/位置/自定义排序。</p>
     *
     * @param category       品类（null = 不过滤）
     * @param keywordPattern LIKE 模式串（null = 不过滤）
     * @param minScore       信用分下限（null = 不过滤）
     * @param offset         偏移（由公共层分页归一后传入）
     * @param limit          条数上限（由公共层分页归一后传入）
     */
    @Select("SELECT merchant_id, name, category, license_json, punishments, inspections, complaint_rate, "
            + "review_rate, credit_score, anomaly_tags, price_version, updated_at "
            + "FROM merchant_archive "
            + "WHERE (#{category} IS NULL OR category = #{category}) "
            + "AND (#{keywordPattern} IS NULL OR name LIKE #{keywordPattern}) "
            + "AND (#{minScore} IS NULL OR credit_score >= #{minScore}) "
            + "ORDER BY credit_score DESC, merchant_id ASC LIMIT #{limit} OFFSET #{offset}")
    List<MerchantArchive> selectPage(@Param("category") String category,
                                     @Param("keywordPattern") String keywordPattern,
                                     @Param("minScore") BigDecimal minScore,
                                     @Param("offset") int offset,
                                     @Param("limit") int limit);

    /**
     * 找好店分页并携带同条件总数：{@code COUNT(*) OVER()} 在不增加查询次数的前提下给出 total。
     *
     * <p>排序与筛选口径与 {@link #selectPage} 完全一致；空页（offset 超过末尾）时窗口函数无行可返回，
     * 由 DAO 调用方回退到 {@link #count} 取总数。</p>
     */
    @Select("SELECT merchant_id, name, category, credit_score, review_rate, complaint_rate, "
            + "COUNT(*) OVER() AS total_count "
            + "FROM merchant_archive "
            + "WHERE (#{category} IS NULL OR category = #{category}) "
            + "AND (#{keywordPattern} IS NULL OR name LIKE #{keywordPattern}) "
            + "AND (#{minScore} IS NULL OR credit_score >= #{minScore}) "
            + "ORDER BY credit_score DESC, merchant_id ASC LIMIT #{limit} OFFSET #{offset}")
    List<MerchantArchivePageRow> selectPageWithTotal(@Param("category") String category,
                                                     @Param("keywordPattern") String keywordPattern,
                                                     @Param("minScore") BigDecimal minScore,
                                                     @Param("offset") int offset,
                                                     @Param("limit") int limit);

    /** 与 {@link #selectPage} 同条件的总数。 */
    @Select("SELECT COUNT(*) FROM merchant_archive "
            + "WHERE (#{category} IS NULL OR category = #{category}) "
            + "AND (#{keywordPattern} IS NULL OR name LIKE #{keywordPattern}) "
            + "AND (#{minScore} IS NULL OR credit_score >= #{minScore})")
    long count(@Param("category") String category,
               @Param("keywordPattern") String keywordPattern,
               @Param("minScore") BigDecimal minScore);

    /**
     * 档案维护：同步公示快照的名称/类目与异常标记（A-03 销警后覆盖写入）。
     *
     * @return 受影响行数；0 = 档案不存在（随 merchant 1:1，应用层先校验商户存在）
     */
    @Update("UPDATE merchant_archive SET name = #{name}, category = #{category}, "
            + "anomaly_tags = #{anomalyTags}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId}")
    int updateSnapshot(MerchantArchive archive);

    /**
     * 价目表新版本的版本锁：{@code price_version} 必须仍等于调用方读到的 {@code expectedVersion}。
     *
     * <p>版本锁写进 {@code WHERE price_version = #{expectedVersion}}：并发更新时后到者命中 0 行，
     * DAO 翻译成 3007（`er.md` §7.3「version 不匹配 → 3007」），且不会插入新的价目版本行。</p>
     *
     * @return 1 = 版本推进成功；0 = 版本已过期（DAO 翻译 3007）
     */
    @Update("UPDATE merchant_archive SET price_version = #{newVersion}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId} AND price_version = #{expectedVersion}")
    int advancePriceVersion(@Param("merchantId") long merchantId,
                            @Param("expectedVersion") int expectedVersion,
                            @Param("newVersion") int newVersion,
                            @Param("updatedAt") LocalDateTime updatedAt);

    /**
     * 信用分公示快照刷新（读模型最终一致，权威在 {@code credit_score} 表）。
     *
     * @return 受影响行数；非 MERCHANT 主体没有档案行，0 行属正常
     */
    @Update("UPDATE merchant_archive SET credit_score = #{creditScore}, updated_at = #{updatedAt} "
            + "WHERE merchant_id = #{merchantId}")
    int updateCreditScore(@Param("merchantId") long merchantId,
                          @Param("creditScore") BigDecimal creditScore,
                          @Param("updatedAt") LocalDateTime updatedAt);
}
