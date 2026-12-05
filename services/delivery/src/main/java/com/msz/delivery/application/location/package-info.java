/**
 * 实时位置用例（{@code POST /delivery/rider/location} 心跳与
 * {@code GET /delivery/orders/{orderId}/rider-location} 买家查询的编排）。
 *
 * <p>分层（07 号 G-05）：只依赖 {@code domain} / {@code pojo} / {@code repository} / {@code config}
 * 与 {@code _common} 的 {@code StringRedisOps} 端口，不 import {@code controller} /
 * {@code infrastructure}。</p>
 *
 * <p>Redis 是<b>可降级</b>依赖（任务 5.4 / design12 §九）：去重与实时位置读写失败只退化为
 * 「不去重 / 位置暂不可用」，心跳受理与轨迹入链（数据库，同一事务）不受影响。</p>
 */
package com.msz.delivery.application.location;