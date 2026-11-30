package com.msz.trade.testsupport;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.domain.support.TradeBusinessException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * PROD 商品读替身（下单用例用）：按 {@code itemId} 返回预置的 {@link ProdItemInfo}，
 * 未预置 = 商品不存在（{@code 3006}，与生产 fail-closed 同码）。
 *
 * <p>不下发真实 HTTP：生产实现在 {@code infrastructure/client/ProdItemClient}，
 * 其契约解析由既有 {@code ProdItemClientTest} 覆盖。</p>
 */
public final class StubProdItemPort implements ProdItemPort {

    private final Map<String, ProdItemInfo> items = new LinkedHashMap<>();

    /** 预置一个商品（可链式调用）。 */
    public StubProdItemPort put(ProdItemInfo info) {
        items.put(info.itemId(), info);
        return this;
    }

    @Override
    public ProdItemInfo fetch(String itemId) {
        ProdItemInfo info = items.get(itemId);
        if (info == null) {
            throw new TradeBusinessException(ErrorCode.OBJECT_NOT_FOUND, "PROD 商品不存在：" + itemId);
        }
        return info;
    }
}