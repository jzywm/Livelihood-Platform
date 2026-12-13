package com.msz.prod.repository;

import com.msz.prod.pojo.entity.SkuEntity;
import java.util.List;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code sku} 表注解式 Mapper：对应 {@code services/prod/docs/er.md} §6.8 数据字典 /
 * §7.8 表设计说明书（商品规格 + 普通库存账本，<b>不分片</b>）。
 *
 * <p><b>索引口径</b>（{@code er.md} §7.8）：{@code PRIMARY KEY(sku_id)}；
 * {@code UNIQUE KEY uk_item_spec(item_id, spec)}——「一商品一规格一行」，也是秒杀按
 * {@code (item_id, spec)} 定位 SKU 的唯一入口；{@code KEY idx_item_id(item_id)}——
 * 商品详情 / PRD-4 规格列表（{@code GET /prod/items/{itemId}/skus}，不分页）取值。
 * 本接口的查询落在 {@code idx_item_id} / {@code uk_item_spec} 最左前缀上，不写
 * {@code SELECT *}、不跨表 JOIN。</p>
 *
 * <p><b>只读</b>：本变更只补 PRD-4 的规格读接口（P-52），不新增库存扣减/回补写路径
 * （{@code sku.stock} 的扣减与回补随 P-30 收口）。</p>
 *
 * <p>返回类型一律为 {@code pojo/entity} 或基础类型（G-18）。</p>
 */
public interface SkuMapper {

    /** {@code er.md} §6.8 的 8 列，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "sku_id, item_id, spec, price, stock, version, created_at, updated_at";

    /**
     * 按商品取全部规格（PRD-4，不分页）。
     *
     * <p>排序固定 {@code spec ASC, sku_id ASC}：{@code uk_item_spec(item_id, spec)} 天然有序，
     * 同一 {@code spec} 不可能重复（唯一键保证），{@code sku_id} 只作为稳定的兜底次序。</p>
     */
    @Select("SELECT " + COLUMNS + " FROM sku WHERE item_id = #{itemId} ORDER BY spec ASC, sku_id ASC")
    List<SkuEntity> selectByItemId(@Param("itemId") long itemId);
}