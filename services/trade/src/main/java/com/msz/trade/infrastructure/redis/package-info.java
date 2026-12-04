/**
 * Redis 原语适配（{@code _common} 的 {@link com.msz.common.redis.StringRedisOps}：六原语 +
 * {@code set(key, value, ttlSeconds)}，design D10）：
 * 桥到 Boot 自动装配的 {@code StringRedisTemplate}，构造不建连，故无 Redis 也能起服务。
 */
package com.msz.trade.infrastructure.redis;