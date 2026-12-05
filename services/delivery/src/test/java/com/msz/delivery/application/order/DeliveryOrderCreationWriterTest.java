package com.msz.delivery.application.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.delivery.pojo.entity.DeliveryOrderEntity;
import com.msz.delivery.pojo.entity.DeliveryOrderEventEntity;
import com.msz.delivery.repository.DeliveryOrderEventMapper;
import com.msz.delivery.repository.DeliveryOrderMapper;
import java.lang.reflect.Method;
import org.apache.ibatis.exceptions.PersistenceException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务 4.2 事务边界的<b>结构性</b>验收（无真库）：
 * <ol>
 *   <li>{@code write} 在同一调用里先写订单、再写事件——顺序固定，事件不会先于订单落库；</li>
 *   <li>订单 INSERT 失败时事件 INSERT 不会被调用（失败即中断，不留半成品）；</li>
 *   <li>{@code write} 带 {@link Transactional}：两张表在同一事务内提交/回滚
 *       （真实的「回滚后两表都无行」由 {@code InternalOrderMysqlTest} 用真事务证明）。</li>
 * </ol>
 */
class DeliveryOrderCreationWriterTest {

    private final DeliveryOrderMapper orderMapper = mock(DeliveryOrderMapper.class);
    private final DeliveryOrderEventMapper eventMapper = mock(DeliveryOrderEventMapper.class);
    private final DeliveryOrderCreationWriter writer =
            new DeliveryOrderCreationWriter(orderMapper, eventMapper);

    @Test
    @DisplayName("4.2 同一事务写入：先 INSERT 订单，再 INSERT 一条 STATUS_CHANGE 事件")
    void writesOrderThenEventInOneCall() {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId("D-1");
        DeliveryOrderEventEntity event = new DeliveryOrderEventEntity();
        event.setOrderId("D-1");
        event.setAction("STATUS_CHANGE");
        when(orderMapper.insert(any())).thenReturn(1);

        assertThat(writer.write(order, event)).isEqualTo(1);

        InOrder inOrder = inOrder(orderMapper, eventMapper);
        inOrder.verify(orderMapper).insert(order);
        inOrder.verify(eventMapper).insert(event);
    }

    @Test
    @DisplayName("4.2 订单 INSERT 失败 → 事件 INSERT 零调用（异常直接上抛，交事务回滚）")
    void doesNotAppendEventWhenOrderInsertFails() {
        DeliveryOrderEntity order = new DeliveryOrderEntity();
        order.setOrderId("D-2");
        DeliveryOrderEventEntity event = new DeliveryOrderEventEntity();
        when(orderMapper.insert(any())).thenThrow(new PersistenceException("insert order failed"));

        assertThatThrownBy(() -> writer.write(order, event))
                .isInstanceOf(PersistenceException.class);

        verify(eventMapper, never()).insert(any());
    }

    @Test
    @DisplayName("4.2 write 标注 @Transactional：一方法一事务边界，回滚可同时撤销两表写入")
    void writeIsTransactional() throws NoSuchMethodException {
        Method write = DeliveryOrderCreationWriter.class
                .getMethod("write", DeliveryOrderEntity.class, DeliveryOrderEventEntity.class);

        assertThat(write.isAnnotationPresent(Transactional.class))
                .as("建单的订单 + 事件必须共享一个事务边界（design D4 / 任务 4.2）")
                .isTrue();
    }
}