package com.msz.prod.repository;

import com.msz.prod.pojo.entity.ItemEntity;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code item} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.1 数据字典 /
 * §7.1 表设计说明书（商品目录主数据，<b>不分片</b>）。
 *
 * <p><b>索引口径</b>（{@code er.md} §7.1）：{@code PRIMARY KEY(item_id)}；
 * {@code idx_supplier_status(supplier_id, status, created_at)}——我的商品列表；
 * {@code idx_category_status(category, status)}——选品广场 MySQL 近似检索；
 * {@code idx_status_updated(status, updated_at)}——审核队列 / 监管列表。
 * 本接口的查询方法逐条落在上述索引的最左前缀上，不写 {@code SELECT *}、不跨表 JOIN。</p>
 *
 * <p><b>状态机写入</b>：{@code DRAFT → REVIEWING → LISTED ⇄ DELISTED}，审核驳回
 * {@code REVIEWING → DRAFT} 复用 {@code delist_reason} 记录驳回理由（D1，不新增枚举值）；
 * 三个条件更新都带 {@code AND status = <期望状态>}，0 行即状态冲突（由用例翻 3007），
 * 绝不做「按主键无条件改状态」。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface ItemMapper {

    /** {@code er.md} §6.1 的 17 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "item_id, supplier_id, category, batch_id, name, spec, price, unit, image_keys, "
            + "report_keys, status, reviewed_at, reviewed_by, delisted_at, delist_reason, created_at, updated_at";

    /** 上架受理落库（{@code status} 由用例按状态机给定；时间列由用例显式写入以保证可重放）。 */
    @Insert("INSERT INTO item (item_id, supplier_id, category, batch_id, name, spec, price, unit, image_keys, "
            + "report_keys, status, reviewed_at, reviewed_by, delisted_at, delist_reason, created_at, updated_at) "
            + "VALUES (#{itemId}, #{supplierId}, #{category}, #{batchId}, #{name}, #{spec}, #{price}, #{unit}, "
            + "#{imageKeys}, #{reportKeys}, #{status}, #{reviewedAt}, #{reviewedBy}, #{delistedAt}, "
            + "#{delistReason}, #{createdAt}, #{updatedAt})")
    int insert(ItemEntity item);

    /** 按主键点查（详情聚合 / 状态迁移前置校验）；{@code PRIMARY KEY(item_id)}。 */
    @Select("SELECT " + COLUMNS + " FROM item WHERE item_id = #{itemId}")
    ItemEntity selectById(@Param("itemId") long itemId);

    /** 本人供应商商品列表（{@code idx_supplier_status} 左前缀 {@code supplier_id}）。 */
    @Select("SELECT " + COLUMNS + " FROM item WHERE supplier_id = #{supplierId} "
            + "ORDER BY created_at DESC, item_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<ItemEntity> selectBySupplier(@Param("supplierId") String supplierId,
                                      @Param("limit") int limit,
                                      @Param("offset") int offset);

    /** 本人供应商商品列表 + 状态筛选（{@code idx_supplier_status} 全前缀）。 */
    @Select("SELECT " + COLUMNS + " FROM item WHERE supplier_id = #{supplierId} AND status = #{status} "
            + "ORDER BY created_at DESC, item_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<ItemEntity> selectBySupplierAndStatus(@Param("supplierId") String supplierId,
                                               @Param("status") String status,
                                               @Param("limit") int limit,
                                               @Param("offset") int offset);

    /** 本人供应商商品总数（与列表同一索引前缀）。 */
    @Select("SELECT COUNT(*) FROM item WHERE supplier_id = #{supplierId}")
    long countBySupplier(@Param("supplierId") String supplierId);

    /** 本人供应商商品总数 + 状态筛选。 */
    @Select("SELECT COUNT(*) FROM item WHERE supplier_id = #{supplierId} AND status = #{status}")
    long countBySupplierAndStatus(@Param("supplierId") String supplierId,
                                  @Param("status") String status);

    /** 审核队列 / 监管列表：按状态取行，按 {@code updated_at} 升序（{@code idx_status_updated}）。 */
    @Select("SELECT " + COLUMNS + " FROM item WHERE status = #{status} "
            + "ORDER BY updated_at ASC, item_id ASC LIMIT #{limit} OFFSET #{offset}")
    List<ItemEntity> selectByStatus(@Param("status") String status,
                                    @Param("limit") int limit,
                                    @Param("offset") int offset);

    /**
     * 待审核商品列表：固定 {@code status = 'REVIEWING'}，按 {@code created_at} 升序（先提先审）、
     * 同时间按 {@code item_id} 升序。
     */
    @Select("SELECT " + COLUMNS + " FROM item WHERE status = 'REVIEWING' "
            + "ORDER BY created_at ASC, item_id ASC LIMIT #{limit} OFFSET #{offset}")
    List<ItemEntity> selectReviewing(@Param("limit") int limit,
                                     @Param("offset") int offset);

    /** 待审核商品总数（固定 {@code status = 'REVIEWING'}）。 */
    @Select("SELECT COUNT(*) FROM item WHERE status = 'REVIEWING'")
    long countReviewing();

    /**
     * 审核通过：{@code REVIEWING → LISTED}，回填 {@code reviewed_at} / {@code reviewed_by}（留痕）。
     *
     * @return 1 = 迁移成功；0 = 商品不在 {@code REVIEWING}（状态冲突，用例翻 3007）
     */
    @Update("UPDATE item SET status = 'LISTED', reviewed_at = #{reviewedAt}, "
            + "reviewed_by = #{reviewedBy}, updated_at = #{updatedAt} "
            + "WHERE item_id = #{itemId} AND status = 'REVIEWING'")
    int approve(@Param("itemId") long itemId,
                @Param("reviewedAt") Instant reviewedAt,
                @Param("reviewedBy") String reviewedBy,
                @Param("updatedAt") Instant updatedAt);

    /**
     * 审核驳回：{@code REVIEWING → DRAFT}，驳回理由复用 {@code delist_reason}（D1，不新增枚举值），
     * 并回填 {@code reviewed_at} / {@code reviewed_by}（审核动作留痕，列已存在、不新增列）。
     *
     * @param reviewedAt 本次驳回时间（写入 {@code reviewed_at}）
     * @param reviewedBy 审核人（脱敏展示，写入 {@code reviewed_by}）
     * @return 1 = 退回成功；0 = 商品不在 {@code REVIEWING}（状态冲突，用例翻 3007）
     */
    @Update("UPDATE item SET status = 'DRAFT', delist_reason = #{reason}, "
            + "reviewed_at = #{reviewedAt}, reviewed_by = #{reviewedBy}, updated_at = #{updatedAt} "
            + "WHERE item_id = #{itemId} AND status = 'REVIEWING'")
    int reject(@Param("itemId") long itemId,
               @Param("reason") String reason,
               @Param("reviewedAt") Instant reviewedAt,
               @Param("reviewedBy") String reviewedBy,
               @Param("updatedAt") Instant updatedAt);

    /**
     * 主动下架：{@code LISTED → DELISTED}，写 {@code delisted_at} 与下架原因（留痕、不物理删除）。
     *
     * @return 1 = 下架成功；0 = 商品不在 {@code LISTED}（重复下架等冲突，用例翻 3007）
     */
    @Update("UPDATE item SET status = 'DELISTED', delisted_at = #{delistedAt}, "
            + "delist_reason = #{reason}, updated_at = #{updatedAt} "
            + "WHERE item_id = #{itemId} AND status = 'LISTED'")
    int delist(@Param("itemId") long itemId,
               @Param("delistedAt") Instant delistedAt,
               @Param("reason") String reason,
               @Param("updatedAt") Instant updatedAt);
}
