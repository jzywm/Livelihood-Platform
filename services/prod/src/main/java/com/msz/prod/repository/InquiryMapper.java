package com.msz.prod.repository;

import com.msz.prod.pojo.entity.InquiryEntity;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code inquiry} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.3 数据字典 /
 * §7.3 表设计说明书（询价工作单，<b>不分片</b>）。
 *
 * <p><b>索引口径</b>（{@code er.md} §7.3）：{@code PRIMARY KEY(inquiry_id)}；
 * {@code idx_account_created(account_id, created_at)}——本人询价列表；
 * {@code idx_supplier_status(supplier_id, status, created_at)}——供应商询价收件箱（按 {@code status} 筛选）。
 * 收件箱的 {@code supplierId} 只来自归属解析链（{@code X-User-Id → supplier_binding}），
 * 永不采用客户端传参（R-03 数据隔离）。</p>
 *
 * <p><b>本变更无写状态入口</b>：{@code status} 只由供应商应答迁移，契约无回应接口，
 * 故这里只提供落库与读取（{@code PENDING → RESPONDED} 的写路径不在本变更，design D14）。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface InquiryMapper {

    /** {@code er.md} §6.3 的 10 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "inquiry_id, account_id, supplier_id, item_id, content, quantity, budget, "
            + "status, responded_at, created_at";

    /** 询价落库：{@code status} 由用例按规则给定（本变更固定 {@code PENDING}）。 */
    @Insert("INSERT INTO inquiry (inquiry_id, account_id, supplier_id, item_id, content, quantity, budget, "
            + "status, responded_at, created_at) VALUES (#{inquiryId}, #{accountId}, #{supplierId}, #{itemId}, "
            + "#{content}, #{quantity}, #{budget}, #{status}, #{respondedAt}, #{createdAt})")
    int insert(InquiryEntity inquiry);

    /** 按主键点查（询价单凭据；仅本人可读，越权 2002）。 */
    @Select("SELECT " + COLUMNS + " FROM inquiry WHERE inquiry_id = #{inquiryId}")
    InquiryEntity selectById(@Param("inquiryId") String inquiryId);

    /** 本人询价列表单页（{@code idx_account_created}）。 */
    @Select("SELECT " + COLUMNS + " FROM inquiry WHERE account_id = #{accountId} "
            + "ORDER BY created_at DESC, inquiry_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<InquiryEntity> selectByAccount(@Param("accountId") long accountId,
                                        @Param("limit") int limit,
                                        @Param("offset") int offset);

    /** 本人询价总数。 */
    @Select("SELECT COUNT(*) FROM inquiry WHERE account_id = #{accountId}")
    long countByAccount(@Param("accountId") long accountId);

    /** 供应商询价收件箱单页（{@code idx_supplier_status} 左前缀；{@code supplierId} 来自归属解析链）。 */
    @Select("SELECT " + COLUMNS + " FROM inquiry WHERE supplier_id = #{supplierId} "
            + "ORDER BY created_at DESC, inquiry_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<InquiryEntity> selectInbox(@Param("supplierId") String supplierId,
                                    @Param("limit") int limit,
                                    @Param("offset") int offset);

    /** 供应商询价收件箱单页 + 状态筛选（{@code PENDING} / {@code RESPONDED}，{@code idx_supplier_status} 全前缀）。 */
    @Select("SELECT " + COLUMNS + " FROM inquiry WHERE supplier_id = #{supplierId} AND status = #{status} "
            + "ORDER BY created_at DESC, inquiry_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<InquiryEntity> selectInboxByStatus(@Param("supplierId") String supplierId,
                                            @Param("status") String status,
                                            @Param("limit") int limit,
                                            @Param("offset") int offset);

    /** 供应商收件箱总数。 */
    @Select("SELECT COUNT(*) FROM inquiry WHERE supplier_id = #{supplierId}")
    long countInbox(@Param("supplierId") String supplierId);

    /** 供应商收件箱总数 + 状态筛选。 */
    @Select("SELECT COUNT(*) FROM inquiry WHERE supplier_id = #{supplierId} AND status = #{status}")
    long countInboxByStatus(@Param("supplierId") String supplierId,
                            @Param("status") String status);
}