package com.msz.prod.infrastructure.evidence;

/**
 * 存证链尾存储（design §2.4）：每条商品一条链，链尾键固定为 {@code prod:evidence:tail:{itemId}}。
 *
 * <p><b>为什么需要 CAS 形状的接口</b>：{@code StringRedisOps} 只有
 * {@code incr/expire/get/getDel/setNx/eval} 六个原语，**没有普通 SET**；而链尾每追加一行都要
 * 覆盖上一条哈希。于是「读当前链尾 → 算新哈希 → 覆盖写」必须是一次原子比较后写，
 * 由 {@link RedisEvidenceTailStore} 用 {@code eval} 完成，接口据此只暴露两件事：</p>
 * <ul>
 *   <li>{@link #read(String)}：读链尾哈希，不存在返回 {@code null}（首行由调用方以
 *       {@code HashChainService.genesisHash()} 起链）；</li>
 *   <li>{@link #append(String, String, String, long)}：仅当当前链尾等于 {@code expectedTail}
 *       （或链尾键缺失且 {@code expectedTail} 等于创世哈希）时写入 {@code newTail} 并设置 TTL，
 *       否则返回 {@code false}——调用方据此判定「链尾被并发改写」，抛
 *       {@link EvidenceChainException} 让业务行回滚。</li>
 * </ul>
 */
public interface EvidenceTailStore {

    /** 读链尾哈希；键不存在（首行或已过期）返回 {@code null}。 */
    String read(String itemId);

    /**
     * 原子推进链尾（比较并写）。
     *
     * @param itemId       商品号
     * @param expectedTail 调用方读到的当前链尾（首行为创世哈希）
     * @param newTail      本次留痕算出的新哈希
     * @param ttlSeconds   链尾键 TTL（秒，必须为正）
     * @return 写入成功 {@code true}；链尾已变化或键缺失但 {@code expectedTail} 不是创世哈希时 {@code false}
     */
    boolean append(String itemId, String expectedTail, String newTail, long ttlSeconds);
}