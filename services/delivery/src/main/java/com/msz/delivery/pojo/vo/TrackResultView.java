package com.msz.delivery.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 轨迹查询结果（契约 {@code TrackResult}，{@code services/delivery/docs/openapi.yaml} 约 2334 行）。
 *
 * <p><b>必填三项</b>：{@code orderId} / {@code points} / {@code hasMore}（契约 {@code required}，
 * R15 后 {@code hasMore} 为必填）。其余字段按契约的可空性处理：</p>
 * <ul>
 *   <li>{@code hash} / {@code chainHead} / {@code chainTail} / {@code nextCursor} 在本服务都可能为
 *       {@code null}（无轨迹、无链锚点、末页），故整类声明 {@link JsonInclude.Include#NON_NULL}：
 *       <b>无值时不输出该键</b>，避免把 {@code null} 塞进契约里非 nullable 的 {@code hash}。</li>
 * </ul>
 *
 * <p><b>chainHead / chainTail 口径</b>（design.md「Open Questions」末条，父 agent 裁决按契约可空性定）：
 * 锚点存在时 {@code chainHead} = 创世哈希（链的起点，即锚点被首次写入前的可推导值），
 * {@code chainTail} = {@code delivery_track_anchor.last_hash}（链尾 / 续写锚点）；无轨迹（无锚点）
 * 时两者均不输出。{@code hash} 与该订单链尾同值（契约示例中两者示例值相同），即整条轨迹的存证总哈希。</p>
 *
 * <p><b>points 永不为 null</b>：无轨迹时是空数组 {@code []}（spec「无轨迹返回空集」），不返回 4xx。</p>
 *
 * <p>本类只有组件访问器、无业务方法（07 号 G-08）。</p>
 *
 * @param orderId    配送单号
 * @param points     本段轨迹点（按服务端时间 + {@code track_id} 稳定升序）
 * @param hash       该订单轨迹存证总哈希（= 链尾；无轨迹时缺省）
 * @param chainHead  轨迹链链头（创世哈希；无轨迹时缺省）
 * @param chainTail  轨迹链链尾（锚点 {@code last_hash}；无轨迹时缺省）
 * @param nextCursor 下一页游标（{@code hasMore=false} 时缺省，不输出 null）
 * @param hasMore    是否还有下一段
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record TrackResultView(String orderId,
                              List<TrackPointView> points,
                              String hash,
                              String chainHead,
                              String chainTail,
                              String nextCursor,
                              boolean hasMore) {
}