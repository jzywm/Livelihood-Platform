package com.msz.trade.application.port;

/**
 * 卖家账户权威映射读端口（任务 7.2 / design D5 / 口径 C-19）。
 *
 * <p><b>为什么必须有这个端口</b>：{@code ProdItemInfo.sellerId()} 是 PROD 的供应商号
 * （{@code s_} 前缀），而 {@code order.seller_id} 是 ACC 数字账户号；两者的权威映射在 PROD 的
 * {@code supplier_binding}（{@code services/prod/docs/er.md} §7.7）。TRADE 不读他人库，
 * <b>禁止</b>用字符串截取、尾号猜测或默认 {@code 0} 之类的方式「造」一个账户号——
 * 供应商号里的数字与账户号没有任何数值关系，猜出来的卖家会让发货鉴权指向错误的人。</p>
 *
 * <p><b>失败语义 = fail-closed</b>（Ruling D）：映射缺失（PROD {@code 404 + 3006}）、绑定状态
 * 不是 {@code ACTIVE}（{@code 200 + status=DISABLED}）、读超时、{@code 5xx}、响应不可解析，
 * 一律由实现抛 {@code com.msz.trade.domain.support.TradeBusinessException}（{@code 5002}，
 * HTTP {@code 504}），调用方据此<b>不落单</b>。实现<b>绝不</b>返回兜底账户号。</p>
 *
 * <p>实现位于 {@code infrastructure/client/SellerAccountClient}（application 不得 import
 * infrastructure，G-05）；用例只依赖本接口。</p>
 */
public interface SellerAccountPort {

    /**
     * 按供应商号解析绑定的卖家账户号（只读）。
     *
     * @param supplierId PROD 供应商号（{@code s_} 前缀，来自 {@code ProdItemInfo.sellerId()}）
     * @return 绑定的 ACC 账户号（{@code supplier_binding.account_id}，非 0）
     * @throws com.msz.trade.domain.support.TradeBusinessException 任何不可用分支 → {@code 5002}
     */
    long resolveAccountId(String supplierId);
}