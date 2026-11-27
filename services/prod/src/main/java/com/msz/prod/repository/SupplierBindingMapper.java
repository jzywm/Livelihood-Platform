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
 * 或运维脚本），本变更不新增绑定类 operation；重复登记由 PK 幂等吸收（{@code ON DUPLICATE KEY UPDATE}
 * 不产生第二行）。{@code status=ACTIVE} 才算绑定，{@code DISABLED} 视为未绑定（越权 2002）。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface SupplierBindingMapper {

    /** {@code er.md} §6.7 的 5 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "account_id, supplier_id, status, created_at, updated_at";

    /**
     * 登记/更新绑定（幂等：{@code account_id} 主键命中时不产生第二行）。
     *
     * <p>刻意不覆盖既有行：种子与运维脚本重复执行都不得改写历史绑定（改状态走显式运维 SQL 并留痕）。</p>
     *
     * @return 1 = 新增；0 = 该账户已有绑定行（重复登记被幂等吸收）
     */
    @Insert("INSERT INTO supplier_binding (account_id, supplier_id, status, created_at, updated_at) "
            + "VALUES (#{accountId}, #{supplierId}, #{status}, #{createdAt}, #{updatedAt}) "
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

    /** 该供应商的绑定行数（{@code idx_supplier_id}）——契约 {@code 3005}「供应商未入驻」的判定依据。 */
    @Select("SELECT COUNT(*) FROM supplier_binding WHERE supplier_id = #{supplierId}")
    long countBySupplierId(@Param("supplierId") String supplierId);
}