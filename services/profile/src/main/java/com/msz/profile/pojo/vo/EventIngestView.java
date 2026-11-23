package com.msz.profile.pojo.vo;

/**
 * 行为事件写入结果（{@code POST /profile/internal/events} 的 {@code data}；任务 2.2）。
 *
 * <p>字段与契约逐条对齐（{@code data.received} / {@code data.deduplicated}，两者都是 {@code int32}）：</p>
 * <ul>
 *   <li>首次成功：{@code received=1}、{@code deduplicated=0}；</li>
 *   <li>同一 {@code eventId} 重试：{@code received=0}、{@code deduplicated=1}——不新增行为行、
 *       <b>不</b>重复累加日聚合计数，也<b>不</b>返回 {@code 3008}（与资金类「幂等键冲突」口径区分）。</li>
 * </ul>
 *
 * @param received     本次接收并写入的事件条数（单事件接入：0 或 1）
 * @param deduplicated 因 {@code eventId} 重复被去重的条数（0 或 1）
 */
public record EventIngestView(int received, int deduplicated) {
}