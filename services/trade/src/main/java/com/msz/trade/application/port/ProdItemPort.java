package com.msz.trade.application.port;

/**
 * PROD 商品读端口（任务 5.1；design D11 的 PROD 行；联调口径 C-10 / E-43）。
 *
 * <p><b>被调契约</b>：{@code GET /prod/items/{itemId}}（PROD 公开 operation，<b>不带</b>
 * {@code X-Internal-Token}；有调用上下文时透传 {@code X-User-*} / {@code X-Request-Id}）。
 * 响应 {@code Envelope<ItemDetailResult>}，其中 {@code data.item} 是 {@code ItemDetail}。</p>
 *
 * <p><b>失败语义 = fail-closed</b>（design D11）：</p>
 * <ul>
 *   <li>商品不存在（PROD {@code 404}）→ {@code TradeBusinessException} 业务码
 *       {@code ErrorCode.OBJECT_NOT_FOUND}（3006）→ HTTP 404；</li>
 *   <li>读超时 / 连接失败 / {@code 5xx} / 响应不可解析 → {@code ErrorCode.DEPENDENCY_TIMEOUT}
 *       （5002）→ HTTP 504。拿不到可信价格就<b>不能</b>下单，绝不造 0 元订单。</li>
 * </ul>
 *
 * <p>实现落 {@code infrastructure/client/ProdItemClient}，由 {@code config/} 装配；
 * 应用层只面向本端口，不感知 {@code RestClient}、路径与超时（07 号 G-05）。</p>
 */
public interface ProdItemPort {

    /**
     * 读取商品（含起售价），供下单计算总额。
     *
     * @param itemId PROD 商品编号（契约形态 {@code item_<雪花>}）
     * @return 商品读结果（{@link ProdItemInfo}）
     * @throws com.msz.trade.domain.support.TradeBusinessException 3006（不存在）或 5002（依赖不可用）
     */
    ProdItemInfo fetch(String itemId);
}
