package com.msz.trade.application.order;

import com.msz.trade.application.port.DeliveryCommand;
import com.msz.trade.application.port.DeliveryItem;
import com.msz.trade.application.port.DeliveryPoint;
import com.msz.trade.application.port.DeliveryPort;
import com.msz.trade.application.port.DeliveryResult;
import com.msz.trade.application.port.SupplierPickup;
import com.msz.trade.application.port.SupplierPickupPort;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.repository.OrderDao;
import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 下单后的建配送单编排（任务 3.4；design D3 / D4 / D5，口径 C-20 / C-21）。
 *
 * <p><b>本类只做一件事</b>：订单事务<b>提交之后</b>判断「能不能建配送单」，能则调 DELIVERY 并把
 * 配送单号写回 {@code order.delivery_order_id}；不能则跳过并记一条含原因的 WARN。订单本身的成功与否
 * 与本类<b>无关</b>——本类永不抛出、永不回滚、永不重试（同 {@code ProfileEventPort} 的旁路口径）。</p>
 *
 * <h2>建单条件（三条同时成立，缺一即跳过）</h2>
 * <ol>
 *   <li>收货坐标齐备：请求携带了成对的 {@code receiverLng} / {@code receiverLat}（校验在
 *       {@code OrderCommandService} 就完成，这里是最后一道「有没有值」）；</li>
 *   <li>收货详址齐备：订单收货地址快照非空白，且长度 {@code <= 200}（DELIVERY 契约
 *       {@code address.detail} 的 {@code maxLength: 200}；超长即不建单，不截断、不伪造短地址）；</li>
 *   <li>取货点齐备：PROD 内部读命中且 {@code pickup_detail} / {@code pickup_lng} / {@code pickup_lat}
 *       三项齐备（{@link SupplierPickupPort} 拿不到就返回 {@code null}）。</li>
 * </ol>
 *
 * <h2>写回口径（design D4）</h2>
 * <p>写回是<b>独立于订单事务</b>的一次条件更新（{@link OrderDao#updateDeliveryOrderId}，
 * {@code WHERE delivery_order_id IS NULL}）：同一订单不会写入第二个不同的配送单号（spec 硬约束），
 * 0 行只记 WARN、不覆盖。失败时 {@code delivery_order_id} 保持 {@code null}，
 * <b>不</b>用交易单号或空串兜底（{@code P-61}）。</p>
 *
 * <h2>为什么单独成类</h2>
 * <p>{@code OrderCommandService} 已经承载状态机 / 幂等 / 越权，再把「取货点 + 收货点 + 建单 + 写回」
 * 四条跨域动作塞进去会让下单主链难以阅读；本类把这块旁路收成一个可单测的单元
 * （{@code OrderDeliveryWiringTest}）。</p>
 */
public class OrderDeliveryWiring {

    /** 商户编号前缀（DELIVERY 契约：{@code m_} 前缀，design D3 / C-20）。 */
    static final String MERCHANT_ID_PREFIX = "m_";

    /** 配送单号列宽（V5 迁移 {@code delivery_order_id varchar(64)}）。 */
    static final int MAX_DELIVERY_ORDER_ID_LENGTH = 64;

    /**
     * 收货详址上限（DELIVERY 契约 {@code address.detail} 的 {@code maxLength: 200}）。
     *
     * <p>TRADE 契约的 {@code receiverAddress} 允许到 255，DELIVERY 只收 200：<b>超长即不建单</b>，
     * 既不截断（等于悄悄改写买家地址）也不伪造短地址（{@code P-63} 同口径）。</p>
     */
    static final int MAX_ADDRESS_DETAIL_LENGTH = 200;

    private static final Logger log = LoggerFactory.getLogger(OrderDeliveryWiring.class);

    private final DeliveryPort deliveryPort;

    private final SupplierPickupPort supplierPickupPort;

    private final OrderDao orderDao;

    private final long riderAccountId;

    /**
     * @param deliveryPort      建单出口（生产实现 {@code infrastructure/client/HttpDeliveryPort}）
     * @param supplierPickupPort 取货点读端口（生产实现 {@code infrastructure/client/SupplierPickupClient}）
     * @param orderDao           订单 DAO（配送单号写回；独立条件更新）
     * @param riderAccountId     演示骑手账号（E-61，缺省 {@value DeliveryCommand#DEFAULT_RIDER_ACCOUNT_ID}）
     */
    public OrderDeliveryWiring(DeliveryPort deliveryPort,
                               SupplierPickupPort supplierPickupPort,
                               OrderDao orderDao,
                               long riderAccountId) {
        this.deliveryPort = Objects.requireNonNull(deliveryPort, "deliveryPort");
        this.supplierPickupPort = Objects.requireNonNull(supplierPickupPort, "supplierPickupPort");
        this.orderDao = Objects.requireNonNull(orderDao, "orderDao");
        this.riderAccountId = riderAccountId > 0L ? riderAccountId : DeliveryCommand.DEFAULT_RIDER_ACCOUNT_ID;
    }

    /**
     * 下单成功后的建配送单旁路（调用方必须在订单事务<b>提交之后</b>调用）。
     *
     * <p><b>永不抛出</b>：任何异常（含端口实现违约抛异常、写回 SQL 失败）都在本方法内吞掉并记 WARN，
     * 因为订单与托管已经落库，配送侧的问题不能反过来毁掉一笔已成功的下单。</p>
     *
     * @param order         已落库的订单行（{@code orderId} / 买家 / 卖家 / 商品 / 数量 / 收货地址快照 / 下单时刻）
     * @param supplierId    PROD 商品返回的供应商号（取货点读取键；允许 {@code null} → 跳过建单）
     * @param receiverLng   请求携带的收货经度（未携带为 {@code null}）
     * @param receiverLat   请求携带的收货纬度（未携带为 {@code null}）
     */
    public void afterOrderCreated(OrderEntity order, String supplierId,
                                  BigDecimal receiverLng, BigDecimal receiverLat) {
        if (order == null) {
            return;
        }
        String orderNo = OrderNumbers.toApi(order.getOrderId());
        try {
            String missing = missingReason(order, receiverLng, receiverLat);
            if (missing != null) {
                log.warn("配送单未建：{}，订单照常成功（design D3）orderId={}", missing, orderNo);
                return;
            }
            SupplierPickup pickup = supplierPickupPort.fetch(supplierId);
            if (pickup == null || !pickup.isComplete()) {
                log.warn("配送单未建：取货点未登记或不完整（供应商主数据 supplier_binding 三列，P-63），"
                        + "订单照常成功（design D3）orderId={} supplierId={}", orderNo, supplierId);
                return;
            }
            DeliveryCommand command = new DeliveryCommand(
                    orderNo,
                    order.getBuyerId(),
                    MERCHANT_ID_PREFIX + order.getSellerId(),
                    riderAccountId,
                    pickup.toDeliveryPoint(),
                    new DeliveryPoint(order.getReceiverAddress(), receiverLng, receiverLat),
                    List.of(new DeliveryItem(order.getItemId(), order.getQty())));
            DeliveryResult result = deliveryPort.createForOrder(command);
            if (result == null || !result.created()) {
                String reason = result == null ? "端口返回 null" : result.reason();
                log.warn("配送单未建：DELIVERY 建单未成功，订单照常成功、不回滚、不重试（design D3）"
                        + "orderId={} cause={}", orderNo, reason);
                return;
            }
            writeBack(orderNo, order, result.deliveryOrderId());
        } catch (RuntimeException e) {
            // 端口实现违约抛异常 / 写回 SQL 失败：一律吞掉（订单已提交，不能因配送失败回滚）
            log.warn("配送单未建（编排异常，已降级、不阻断下单）orderId={} cause={}", orderNo, e.toString());
        }
    }

    /**
     * 收货侧齐备性判定：返回第一个不满足项的可辨识描述，齐备返回 {@code null}。
     *
     * <p>取货点不在这里判（要先读 PROD），但「收货坐标 + 收货详址」不满足时<b>不必发起 PROD 读</b>，
     * 少一次跨服务调用、也少一条会让人误以为「取货点有问题」的日志。</p>
     *
     * <p><b>超长判据放在调 DELIVERY 之前</b>：{@code address.detail} 超过 200 时 DELIVERY 必然拒绝，
     * 早判一条 WARN（含 {@code receiverAddress 超长>200} 与订单号）比发一次注定失败的请求更可排查；
     * 这里<b>不</b>截断地址，也不拿短地址兜底。</p>
     */
    private static String missingReason(OrderEntity order, BigDecimal receiverLng, BigDecimal receiverLat) {
        if (receiverLng == null || receiverLat == null) {
            return "收货坐标缺失（请求未携带成对的 receiverLng / receiverLat）";
        }
        String address = order.getReceiverAddress();
        if (address == null || address.isBlank()) {
            return "收货详址缺失（receiverAddress 为空，DELIVERY 要求 address.detail 必填）";
        }
        if (address.length() > MAX_ADDRESS_DETAIL_LENGTH) {
            return "receiverAddress 超长>" + MAX_ADDRESS_DETAIL_LENGTH
                    + "（DELIVERY 契约 address.detail maxLength=200，不调用建单接口、不截断、不伪造短地址）";
        }
        return null;
    }

    /** 配送单号写回（独立事务 + 先写者胜），失败只记 WARN、不覆盖已有值。 */
    private void writeBack(String orderNo, OrderEntity order, String deliveryOrderId) {
        String id = deliveryOrderId == null ? "" : deliveryOrderId.trim();
        if (id.isEmpty()) {
            log.warn("配送单已建但未返回配送单号（不写 delivery_order_id、不拿交易单号兜底）orderId={}", orderNo);
            return;
        }
        if (id.length() > MAX_DELIVERY_ORDER_ID_LENGTH) {
            log.warn("配送单号超长（>{}，不截断、不写回）orderId={} deliveryOrderId={}",
                    MAX_DELIVERY_ORDER_ID_LENGTH, orderNo, id);
            return;
        }
        int rows = orderDao.updateDeliveryOrderId(order.getOrderId(), id, order.getCreatedAt());
        if (rows == 0) {
            log.warn("配送单号未写回（订单已有配送单号或订单行不存在，同一订单不写第二个单号）"
                    + "orderId={} deliveryOrderId={}", orderNo, id);
            return;
        }
        order.setDeliveryOrderId(id);
        log.info("配送单号已写回 orderId={} deliveryOrderId={}", orderNo, id);
    }
}