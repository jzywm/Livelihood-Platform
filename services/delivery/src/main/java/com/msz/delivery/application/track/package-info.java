/**
 * 轨迹存证链（{@code delivery_track} + {@code delivery_track_anchor}）的写入口。
 *
 * <p>design D9：同一订单串行用 {@code delivery_track_anchor} 行锁（{@code SELECT ... FOR UPDATE}），
 * 不用 Redis 锁；「锁锚点 → 追加点 → 更新 {@code last_hash}」在同一事务内完成。</p>
 *
 * <p>分层（07 号 G-05）：只依赖 {@code domain} / {@code pojo} / {@code repository} 与
 * {@code _common} 的 {@code HashChainService} / {@code IdGenerator}。</p>
 */
package com.msz.delivery.application.track;