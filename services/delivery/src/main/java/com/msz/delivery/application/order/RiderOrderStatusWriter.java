package com.msz.delivery.application.order;

import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderEventMapper;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 骑手取货/送达上报的<b>唯一事务边界</b>（任务 7.1）：状态推进与事件追加必须同生同灭。
 *
 * <p><b>两个动作的写集合</b>：</p>
 * <ul>
 *   <li>{@code PICKUP}：状态不变（仍 {@code DELIVERING}，design D4），只追加一条
 *       {@code RIDER_PICKUP} 事件（{@link #recordPickup}）；</li>
 *   <li>{@code DELIVERED}：条件更新 {@code status DELIVERING → DELIVERED} + 追加一条
 *       {@code RIDER_DELIVER} 事件（{@link #markDelivered}），同一事务提交。</li>
 * </ul>
 *
 * <p><b>为什么单独一个 Bean</b>：{@code @Transactional} 只对经 Spring 代理的调用生效；把写库动作
 * 收在这里，编排（鉴权、状态闸门、围栏判定、Redis 联动）留在
 * {@link RiderOrderStatusService}，事务边界因此只有一处、可被单测直接钉住（与
 * {@code DeliveryOrderCreationWriter} 同构）。</p>
 *
 * <p><b>并发与回滚</b>：{@link #markDelivered} 用 {@code WHERE status = 'DELIVERING'} 的条件更新，
 * 影响行数为 0 说明别的请求已经推进过状态——抛 {@code 422 + 3007}（{@code STATUS_NOT_ALLOWED}），
 * 事务回滚，事件不会落库，也就不会出现「状态没变、时间轴多一条」。事件写入失败同理整笔回滚。</p>
 */
@Service
public class RiderOrderStatusWriter {

    private final DeliveryOrderMapper orderMapper;
    private final DeliveryOrderEventMapper eventMapper;

    public RiderOrderStatusWriter(DeliveryOrderMapper orderMapper,
                                  DeliveryOrderEventMapper eventMapper) {
        this.orderMapper = Objects.requireNonNull(orderMapper, "orderMapper");
        this.eventMapper = Objects.requireNonNull(eventMapper, "eventMapper");
    }

    /**
     * 记录一次取货上报（{@code RIDER_PICKUP}；订单状态不变）。
     *
     * @param event 已组装好的事件行（{@code action=RIDER_PICKUP}、{@code from/to=DELIVERING}）
     * @return 事件 INSERT 影响行数（1）
     */
    @Transactional
    public int recordPickup(DeliveryOrderEventEntity event) {
        Objects.requireNonNull(event, "event");
        return eventMapper.insert(event);
    }

    /**
     * 送达落库：{@code DELIVERING → DELIVERED} 条件更新 + {@code RIDER_DELIVER} 事件，同一事务。
     *
     * @param orderId    配送单号
     * @param fromStatus 期望的当前状态（{@code DELIVERING}）
     * @param toStatus   目标状态（{@code DELIVERED}）
     * @param event      与状态变更同批落库的事件行（{@code action=RIDER_DELIVER}）
     * @return 状态 UPDATE 影响行数（恒为 1；为 0 已按状态冲突抛出）
     * @throws DeliveryBusinessException 3007（{@code STATUS_NOT_ALLOWED}）：状态已被并发请求推进
     */
    @Transactional
    public int markDelivered(String orderId, String fromStatus, String toStatus,
                             DeliveryOrderEventEntity event) {
        Objects.requireNonNull(orderId, "orderId");
        Objects.requireNonNull(event, "event");
        int rows = orderMapper.updateStatus(orderId, fromStatus, toStatus);
        if (rows != 1) {
            throw new DeliveryBusinessException(DeliveryErrorCode.STATUS_NOT_ALLOWED,
                    DeliveryErrorReason.STATUS_NOT_ALLOWED,
                    "送达并发冲突：订单当前状态已不是 " + fromStatus + "，orderId=" + orderId);
        }
        eventMapper.insert(event);
        return rows;
    }
}