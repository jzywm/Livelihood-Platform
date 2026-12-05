package com.msz.trade.application.port;

/**
 * 供应商取货点读端口（design D1 / 口径 C-21；TRADE → PROD 服务端间直连）。
 *
 * <p><b>被调契约</b>：{@code GET /prod/internal/suppliers/{supplierId}/pickup}
 * （{@code services/prod/docs/openapi.yaml} 的 {@code x-external-interfaces}，不进公开 {@code paths}）：
 * 成功 {@code 200 + data{supplierId,status,pickup}}，{@code pickup} 为
 * {@code {detail,lng,lat}} 或 {@code null}（未登记 / 部分登记）。鉴权 {@code X-Internal-Token}
 * （TRADE 出向取 {@code TRADE_INTERNAL_TOKEN}，E-44）。</p>
 *
 * <p><b>失败语义 = best-effort 降级</b>（design D3 / C-21）：</p>
 * <ul>
 *   <li>无绑定行 {@code 404 + 3006} → {@code null}（按「无取货点」处理）；</li>
 *   <li>{@code 200 + pickup=null}（未登记 / 部分登记）→ {@code null}；</li>
 *   <li>绑定 {@code DISABLED} → {@code null}（fail-closed：不可建单，绝不拿旧坐标凑）；</li>
 *   <li>读超时 / 连接失败 / {@code 5xx} / 响应不可解析 → {@code null} + WARN。</li>
 * </ul>
 *
 * <p><b>永不抛异常</b>：取货点拿不到只是「本期不建配送单」，不能反过来让下单失败
 * （spec「任一坐标缺失 → MUST NOT 调用 DELIVERY，订单仍 MUST 创建成功并返回 200」）。</p>
 *
 * <p>实现落 {@code infrastructure/client/SupplierPickupClient}，由 {@code config/} 装配；
 * 应用层不感知路径、请求头与超时（07 号 G-05）。</p>
 */
public interface SupplierPickupPort {

    /**
     * 「没有取货点来源」的空实现（历史用例 / 未配置 PROD 内部读时使用）：恒返回 {@code null}，
     * 即永不建配送单——<b>不是</b>「取货点在 (0,0)」。
     */
    SupplierPickupPort NO_PICKUP = supplierId -> null;

    /**
     * 读取供应商取货点。
     *
     * @param supplierId 供应商编号（{@code s_} 前缀，即 PROD 商品返回的 {@code supplierId}；允许 {@code null}）
     * @return 三字段齐备的取货点；未登记 / 未绑定 / 已解绑 / 依赖不可用一律 {@code null}
     */
    SupplierPickup fetch(String supplierId);
}