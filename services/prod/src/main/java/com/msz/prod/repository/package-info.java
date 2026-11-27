/**
 * 持久化访问：DAO 支撑类 + MyBatis Mapper（注解 SQL）。
 *
 * <p>接口名一律以 {@code Mapper} 结尾（07 号 G-07），方法返回 {@code pojo/entity}、
 * 不得返回 {@code *View} / {@code *Body}（G-18）。本变更 6 个 Mapper 对应
 * {@code er.md} 的 6 张表：{@code item} / {@code favorite}（按月分表）/ {@code inquiry} /
 * {@code seckill_activity} / {@code seckill_sku} / {@code supplier_binding}。</p>
 *
 * <p>本服务与 CRED / PROFILE 同款：不引 {@code mybatis-spring}、不用 {@code @MapperScan}，
 * 由 DAO 支撑类拼 {@code SqlSessionFactory} 并显式注册 Mapper（design D1）。</p>
 */
package com.msz.prod.repository;