package com.msz.prod.repository;

import com.msz.prod.pojo.entity.SupplierBindingEntity;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code supplier_binding} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.7 数据字典 /
 * §7.7 表设计说明书（账户 → 供应商多对一，<b>不分片</b>）。
 *
 * <p><b>索引口径</b>（{@code er.md} §7.7）：{@code PRIMARY KEY(account_id)}——「按账户取供应商」走 PK 点查；
 * {@code KEY idx_supplier_id(supplier_id)}（<b>普通索引、不唯一</b>）——「按供应商列账户」走索引扫描，
 * 允许同一供应商由多个账户管理；不建其他索引。解析方向永远是 {@code account → supplier}。</p>
 *
 * <p><b>写入来源</b>：绑定行只由初始化/运维登记产生（Flyway 种子 {@code V3__supplier_binding_seed.sql}
 * / {@code V6__supplier_binding_cred_subject.sql} 或运维脚本），本变更不新增绑定类 operation；
 * 重复登记由 PK 幂等吸收（{@code ON DUPLICATE KEY UPDATE} 不产生第二行）。{@code status=ACTIVE}
 * 才算绑定，{@code DISABLED} 视为未绑定（越权 2002）。</p>
 *
 * <p><b>信用主体号权威映射</b>（{@code cred_subject_id}，V6 迁移追加，P-66 方案②）：由登记方写入，
 * 是 {@code CredSubjectResolver} 在 {@code s_} 前缀分支读取的唯一权威列；查询列清单已包含该列，
 * 依赖 {@code mapUnderscoreToCamelCase} 映射到 {@code SupplierBindingEntity.credSubjectId}
 * （注解式 Mapper 无 XML ResultMap）。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface SupplierBindingMapper {

    /**
     * {@code er.md} §6.7 的 9 列（5 列绑定 + 3 列取货点（V4 追加）+ 1 列信用主体号权威映射（V6 追加）），
     * 显式列清单（禁 {@code SELECT *}）。
     */
    String COLUMNS = "account_id, supplier_id, status, created_at, updated_at, "
            + "pickup_detail, pickup_lng, pickup_lat, cred_subject_id";

    /**
     * 登记/更新绑定（幂等：{@code account_id} 主键命中时不产生第二行）。
     *
     * <p>刻意不覆盖既有行：种子与运维脚本重复执行都不得改写历史绑定（改状态走显式运维 SQL 并留痕）。</p>
     *
     * @return 1 = 新增；0 = 该账户已有绑定行（重复登记被幂等吸收）
     */
    @Insert("INSERT INTO supplier_binding (account_id, supplier_id, status, created_at, updated_at, "
            + "pickup_detail, pickup_lng, pickup_lat, cred_subject_id) "
            + "VALUES (#{accountId}, #{supplierId}, #{status}, #{createdAt}, #{updatedAt}, "
            + "#{pickupDetail}, #{pickupLng}, #{pickupLat}, #{credSubjectId}) "
            + "ON DUPLICATE KEY UPDATE account_id = account_id")
    int insert(SupplierBindingEntity binding);

    /** 按账户点查（归属解析链唯一查询：{@code PRIMARY KEY(account_id)}，返回 {@code ACTIVE}/{@code DISABLED} 原值）。 */
    @Select("SELECT " + COLUMNS + " FROM supplier_binding WHERE account_id = #{accountId}")
    SupplierBindingEntity selectByAccountId(@Param("accountId") long accountId);

    /** 按供应商列账户（{@code idx_supplier_id}，不唯一：一供应商可多账户）。 */
    @Select("SELECT " + COLUMNS + " FROM supplier_binding WHERE supplier_id = #{supplierId} "
            + "ORDER BY account_id ASC LIMIT #{limit} OFFSET #{offset}")
    List<SupplierBindingEntity> selectBySupplierId(@Param("supplierId") String supplierId,
                                                   @Param("limit") int limit,
                                                   @Param("offset") int offset);

    /**
     * 按供应商列出<b>全部</b>绑定行（含 {@code DISABLED}），排序在 SQL 内<b>写死</b>
     * {@code ORDER BY account_id ASC}（本变更 7.1 / 裁决 Ruling C）。
     *
     * <p><b>为什么必须写死排序</b>：同一个 {@code supplier_id} 允许有多条 {@code ACTIVE} 绑定
     * （交接期旧绑未及时置 {@code DISABLED}）。内部读接口
     * {@code GET /prod/internal/suppliers/{supplierId}/account} 要取 {@code account_id} <b>最小</b>的那条
     * 当历史主运营方，并打 WARN 暴露脏数据；{@code idx_supplier_id} 是<b>普通索引、不唯一</b>，
     * 不带 {@code ORDER BY} 时行序由执行计划决定，<b>不得依赖</b>。应用层
     * （{@code application/supplier/SupplierAccountQuery}）再取一次最小值作双保险。</p>
     *
     * <p><b>为什么不分页</b>：一个供应商的绑定行是「多运营/交接」量级（个位数），内部读接口需要
     * 全部候选才能判「多条 ACTIVE」并记 WARN；分页会把第 2 条以后的 {@code ACTIVE} 藏起来，
     * 正好掩盖需要暴露的脏数据。只读查询，不改任何行。</p>
     *
     * <p><b>取货点三列一并映射</b>（{@code pickup_detail} / {@code pickup_lng} / {@code pickup_lat}，
     * V4 迁移追加）：内部读 {@code GET /prod/internal/suppliers/{supplierId}/pickup} 要在同一次
     * 索引扫描里取到三列，避免二次点查；三列均可空，原样映射为 {@code null}（不在这里补默认坐标，
     * 是否「已登记」由用例层按三列齐备判定）。本 Mapper 为注解式，无 XML 映射文件，
     * 列清单只有 {@link #COLUMNS} 一处。</p>
     *
     * @param supplierId 供应商编号（{@code s_} 前缀，走 {@code idx_supplier_id}）
     * @return 该供应商的全部绑定行，按 {@code account_id} 升序（无行返回空列表）
     */
    @Select("SELECT " + COLUMNS + " FROM supplier_binding WHERE supplier_id = #{supplierId} "
            + "ORDER BY account_id ASC")
    List<SupplierBindingEntity> selectAllBySupplierId(@Param("supplierId") String supplierId);

    /** 该供应商的绑定行数（{@code idx_supplier_id}）——契约 {@code 3005}「供应商未入驻」的判定依据。 */
    @Select("SELECT COUNT(*) FROM supplier_binding WHERE supplier_id = #{supplierId}")
    long countBySupplierId(@Param("supplierId") String supplierId);
}
