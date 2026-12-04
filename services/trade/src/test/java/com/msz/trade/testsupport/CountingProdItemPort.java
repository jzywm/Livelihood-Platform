package com.msz.trade.testsupport;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.ProdItemInfo;
import com.msz.trade.application.port.ProdItemPort;
import com.msz.trade.domain.support.TradeBusinessException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * PROD 商品读的可观测替身（任务 6.2「不改库存」用例）：记录读次数，并持有一个
 * <b>不会变化</b>的「库存读数」。
 *
 * <p>PROD 侧目前没有 {@code sku.stock} 表（design 事实一条），本类用 {@link #availableStock()}
 * 模拟「商品可用库存展示值」：它只在测试里被读取、没有任何写入方法——TRADE 连改库存的通道都不存在，
 * 用例再断言操作前后读数一致、且响应体不含库存/回补字段。</p>
 */
public final class CountingProdItemPort implements ProdItemPort {

    private final Map<String, ProdItemInfo> items = new LinkedHashMap<>();

    private final AtomicInteger reads = new AtomicInteger();

    private final int stockReading;

    /**
     * @param stockReading 模拟的 PROD 可用库存读数（本类不提供任何修改入口）
     */
    public CountingProdItemPort(int stockReading) {
        this.stockReading = stockReading;
    }

    /** 预置一个商品（可链式调用）。 */
    public CountingProdItemPort put(ProdItemInfo info) {
        items.put(info.itemId(), info);
        return this;
    }

    @Override
    public ProdItemInfo fetch(String itemId) {
        reads.incrementAndGet();
        ProdItemInfo info = items.get(itemId);
        if (info == null) {
            throw new TradeBusinessException(ErrorCode.OBJECT_NOT_FOUND, "PROD 商品不存在：" + itemId);
        }
        return info;
    }

    /** PROD 库存读数（操作前后必须完全一致）。 */
    public int availableStock() {
        return stockReading;
    }

    /** 商品读调用次数（下单 1 次 + 支付补读品类 1 次；取消不读）。 */
    public int readCount() {
        return reads.get();
    }
}