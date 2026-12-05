/**
 * Redis 技术实现：实时位置与心跳去重共用的 {@code StringRedisOps} 装配件。
 *
 * <p>两个实现：生产用 {@code _common} 的 {@code LettuceStringRedisOps}（配置
 * {@code delivery.redis.uri} 非空时）；未配置 Redis 时用本包的 {@link
 * com.msz.delivery.infrastructure.redis.InMemoryStringRedisOps} 进程内兜底（父 agent 裁决 R1）。</p>
 */
package com.msz.delivery.infrastructure.redis;