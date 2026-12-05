/**
 * 建单用例（{@code POST /delivery/internal/orders}）的编排与事务边界面。
 *
 * <p>分层（07 号 G-05）：本包只依赖 {@code domain} / {@code pojo} / {@code repository} 与
 * {@code _common} 的端口（{@code StringRedisOps} / {@code IdGenerator}），不 import
 * {@code controller} / {@code infrastructure}；Redis 与号源均由 {@code config} 装配注入。</p>
 *
 * <p>幂等口径（design D8 / R18）：正确性锚点是 {@code delivery_order.uk_trade_order} 唯一索引，
 * Redis 只承担「同一 {@code Idempotency-Key} 绑定了不同 {@code tradeOrderId}」的误用守卫，
 * 缓存不可用时该守卫退化、建单不受影响。</p>
 */
package com.msz.delivery.application.order;