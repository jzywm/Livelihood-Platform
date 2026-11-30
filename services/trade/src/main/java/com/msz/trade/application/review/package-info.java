/**
 * 交易互评与单品评价聚合的用例层（任务 7.1 / 7.2）。
 *
 * <p>两个类各守一条边界：</p>
 * <ul>
 *   <li>{@link com.msz.trade.application.review.ReviewCommandService}：
 *       {@code POST /trade/orders/{orderId}/review} 的写用例（身份 / 状态 / 唯一键 / CRED 上报）；</li>
 *   <li>{@link com.msz.trade.application.review.ItemReviewQueryService}：
 *       {@code GET /trade/internal/items/{itemId}/reviews} 的内部只读聚合
 *       （{@code reviewCount} / {@code positiveRate} / 分页列表）。</li>
 * </ul>
 *
 * <p>controller 只做「取身份 / 取头 / 包 Envelope」，repository 只做「一方法一 SQL」，
 * 状态机与聚合口径都收敛在本包（07 号 §2.5）。依赖方向：application 可以依赖 {@code repository}
 * 与 {@code pojo}，不得 import {@code controller} / {@code infrastructure}（07 号 G-05）。</p>
 */
package com.msz.trade.application.review;