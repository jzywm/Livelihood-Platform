package com.msz.trade.controller;

import com.msz.common.api.Envelope;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.repository.OrderDao;
import java.math.BigDecimal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * <b>测试专用</b> controller（{@code src/test/**}，父 agent Ruling 3）：把「月表入口缺
 * {@code createdAt}」这条调用形态原样暴露到 HTTP 层，用来断言生产
 * {@link GlobalExceptionHandler} 给出 {@code 400 + 1003}。
 *
 * <p>它刻意不设置 {@code order.createdAt}——真实的 {@code POST /trade/orders} 由后续组实现，
 * 本组不新增业务接口（契约唯一可手改源是 {@code services/trade/docs/openapi.yaml}）。</p>
 */
@RestController
@RequestMapping("/test/sharding")
public class TradeShardingTestController {

    private final OrderDao orderDao;

    public TradeShardingTestController(OrderDao orderDao) {
        this.orderDao = orderDao;
    }

    /**
     * 缺 {@code createdAt} 的下单探针：生产 DAO 在开 session 之前抛 1003。
     *
     * <p>若校验被移除，这里会去连一个不可达数据源并最终 500 —— 用例因此能抓住回退。</p>
     */
    @PostMapping("/orders")
    public Envelope<Object> createOrderWithoutCreatedAt(@RequestBody OrderProbeBody body) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(8001L);
        order.setBuyerId(body.buyerId());
        order.setSellerId(body.sellerId());
        order.setItemId(body.itemId());
        order.setItemName("探针商品");
        order.setQty(body.qty());
        order.setTotalAmount(body.totalAmount() == null ? BigDecimal.ZERO : body.totalAmount());
        order.setFeeRate(new BigDecimal("0.0125"));
        order.setStatus("PENDING_PAYMENT");
        // 故意不设 createdAt：验证 repository 边界 1003
        orderDao.insert(order);
        return Envelope.ok(Boolean.TRUE, "");
    }
}