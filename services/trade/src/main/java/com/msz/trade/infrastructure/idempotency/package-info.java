/**
 * 下单幂等的 Redis 槽位实现（design D4 / Ruling 3，键 {@code trade:idem:{buyerId}:{idemKey}}）。
 *
 * <p>失败语义 fail-open：Redis 不可用时只记 WARN、返回「抢占成功」，由 DB {@code uk_idem} 兜底。</p>
 */
package com.msz.trade.infrastructure.idempotency;