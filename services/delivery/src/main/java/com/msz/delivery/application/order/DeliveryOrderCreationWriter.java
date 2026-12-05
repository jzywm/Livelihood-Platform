package com.msz.delivery.application.order;

import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderEventMapper;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 建单的<b>唯一事务边界</b>（任务 4.2 / design D4）：在同一事务内写
 * {@code delivery_order}（{@code status=DELIVERING}）与一条 {@code delivery_order_event}
 * （{@code action=STATUS_CHANGE}、{@code operator_type=SYSTEM}、{@code reason} 注明演示口径）。
 *
 * <p><b>为什么单独一个 Bean</b>：{@code @Transactional} 只在经 Spring 代理的调用上生效，若把它写在
 * {@link DeliveryOrderCreationService} 的私有/同类方法上会静默失效（自调用不过代理）。把「两张表一起写」
 * 收在这里，编排（幂等判定、Redis 守卫、唯一键兜底）留在调用方，事务边界因此只有一处、可被单测直接钉住。</p>
 *
 * <p><b>为什么不用 {@code DeliveryOrderEventRepository#append}</b>：该仓储一方法一 session、自行提交，
 * 与订单写入不同事务；建单要求「状态变了但时间轴缺失」不可能出现，故这里直接用
 * {@link DeliveryOrderEventMapper} 并入本事务（仓储类的 javadoc 已明示这一用法）。</p>
 *
 * <p><b>回滚口径</b>：任一 {@code INSERT} 抛异常（含 {@code uk_trade_order} 冲突）整笔回滚，
 * 两表都不留行；调用方在事务外捕获唯一键冲突并回查首单（design D8：正确性锚点是唯一索引，不是 Redis）。</p>
 */
@Service
public class DeliveryOrderCreationWriter {

    private final DeliveryOrderMapper orderMapper;
    private final DeliveryOrderEventMapper eventMapper;

    public DeliveryOrderCreationWriter(DeliveryOrderMapper orderMapper,
                                       DeliveryOrderEventMapper eventMapper) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.eventMapper = Objects.requireNonNull(eventMapper, "eventMapper");
    }

    /**
     * 同一事务内追加配送单与系统事件（{@code REQUIRED}：已有事务时加入，保证回滚语义一致）。
     *
     * @param order 待落库的配送单（{@code status=DELIVERING}、{@code rider_id} 演示值、坐标齐全）
     * @param event 与订单同批落库的 {@code STATUS_CHANGE} 系统事件
     * @return 配送单 INSERT 影响行数（1）
     */
    @Transactional
    public int write(DeliveryOrderEntity order, DeliveryOrderEventEntity event) {
        Objects.requireNonNull(order, "order");
        Objects.requireNonNull(event, "event");
        int rows = orderMapper.insert(order);
        eventMapper.insert(event);
        return rows;
    }
}