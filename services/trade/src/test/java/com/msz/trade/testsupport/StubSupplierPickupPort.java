package com.msz.trade.testsupport;

import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.application.port.SupplierPickupPort;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 取货点端口替身（任务 3.4 / 3.6）：按 {@code supplierId} 返回预置的取货点，未预置即 {@code null}
 * （与生产客户端「未登记 / 未绑定 / 不可用 → null」的降级语义一致）。
 *
 * <p>本替身<b>不</b>记录调用次数：调用与否由 {@code RecordingDeliveryPort} 的命令列表间接证明
 * （取货点缺失时 DELIVERY 一次都不该被调用）。</p>
 */
public final class StubSupplierPickupPort implements SupplierPickupPort {

    private final Map<String, SupplierPickup> pickups = new LinkedHashMap<>();

    /**
     * 预置一个供应商的取货点。
     *
     * @param supplierId 供应商编号（{@code s_} 前缀）
     * @param pickup     取货点（允许 {@code null}：显式表达「该供应商未登记」）
     * @return 本替身（链式）
     */
    public StubSupplierPickupPort bind(String supplierId, SupplierPickup pickup) {
        pickups.put(supplierId, pickup);
        return this;
    }

    @Override
    public SupplierPickup fetch(String supplierId) {
        return pickups.get(supplierId);
    }
}