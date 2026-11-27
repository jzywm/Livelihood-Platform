/**
 * 持久化实体：与 {@code er.md} 的 6 张表一一对应（{@code item} / {@code favorite} /
 * {@code inquiry} / {@code seckill_activity} / {@code seckill_sku} / {@code supplier_binding}）。
 *
 * <p><b>命名</b>：统一 {@code *Entity} 后缀（{@code ItemEntity} / {@code FavoriteEntity} /
 * {@code InquiryEntity} / {@code SeckillActivityEntity} / {@code SeckillSkuEntity} /
 * {@code SupplierBindingEntity}）。不加后缀的 {@code Item} 会被 07 号 G-11 判红
 * （{@code pojo/entity/} 下类名不得以 {@code View|Body|Result|Summary|Outcome|Item} 结尾），
 * 服务级 design §2 也已按 {@code *Entity} 定名。</p>
 *
 * <p>字段名 = 列名 camelCase；枚举列（{@code item.status} / {@code favorite.target_type} /
 * {@code inquiry.status} / {@code seckill_activity.status} / {@code supplier_binding.status}）
 * 以 {@code String} 承载字面量——枚举本体归 {@code domain/}（组 7 的 {@code ItemStatus} 等），
 * 此处不重复定义以免 G-13 简单类名冲突。</p>
 *
 * <p>实体只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
package com.msz.prod.pojo.entity;