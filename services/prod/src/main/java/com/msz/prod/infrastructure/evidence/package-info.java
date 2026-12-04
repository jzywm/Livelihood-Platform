/**
 * 存证适配（design §2.4 / 变更设计 D5）：哈希链与链尾键 {@code prod:evidence:tail:{itemId}}。
 *
 * <p>本包只做「公共哈希链 {@code com.msz.common.evidence.HashChainService} ↔ Redis 链尾」的适配，
 * 不含状态机判断、不决定何时留痕（触发点在 {@code application/} 的审核/下架用例），也不新增业务表。</p>
 *
 * <p>原语边界：{@code com.msz.common.redis.StringRedisOps} 的原语是
 * {@code incr/expire/get/getDel/setNx/eval} 六个，外加覆盖写 {@code set(key,value,ttlSeconds)}（D10）；
 * 覆盖写有了、但没有「比较后写」，链尾覆盖写因此仍走
 * {@link com.msz.prod.infrastructure.evidence.RedisEvidenceTailStore#APPEND_SCRIPT} 的 Lua 比较并写。</p>
 */
package com.msz.prod.infrastructure.evidence;