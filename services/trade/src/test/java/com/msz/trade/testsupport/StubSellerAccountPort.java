package com.msz.trade.testsupport;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.domain.support.TradeBusinessException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 卖家账户映射替身（任务 7.2 用例）：{@code supplierId → accountId} 预置映射，
 * 未预置即「PROD 无绑定」，抛与生产同码的 {@code 5002}。
 *
 * <p>与 {@link StubProdItemPort} 同口径：不连 PROD，生产实现（{@link
 * com.msz.trade.infrastructure.client.SellerAccountClient}）的 HTTP 解析由客户端用例覆盖。</p>
 */
public final class StubSellerAccountPort implements SellerAccountPort {

    private final Map<String, Long> bindings = new LinkedHashMap<>();

    /** 预置一条 ACTIVE 绑定（可链式调用）。 */
    public StubSellerAccountPort bind(String supplierId, long accountId) {
        bindings.put(supplierId, accountId);
        return this;
    }

    @Override
    public long resolveAccountId(String supplierId) {
        Long accountId = bindings.get(supplierId == null ? null : supplierId.trim());
        if (accountId == null) {
            // 与生产同码：未绑定 / DISABLED / 任何不可用分支一律 fail-closed 5002
            throw new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "解析卖家账户失败（测试替身：无绑定）：supplierId=" + supplierId);
        }
        return accountId;
    }
}