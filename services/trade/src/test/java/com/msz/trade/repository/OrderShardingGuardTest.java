package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import com.msz.common.api.ErrorCode;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.EscrowEntity;
import com.msz.trade.pojo.entity.OrderEntity;
import java.time.LocalDateTime;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.2 验收第 3 条：缺 {@code created_at} → <b>1003 且不落库</b>（父 agent Ruling 3 方案 a）。
 *
 * <p>被测对象是生产 {@link OrderDao} / {@link EscrowDao}：{@link SqlSessionFactory} 用 Mockito 替身，
 * 断言两件事——</p>
 * <ol>
 *   <li>抛的是 {@link TradeBusinessException} 且码为 {@link ErrorCode#PARAM_RANGE}（1003），
 *       由 {@code controller/GlobalExceptionHandler} 翻 {@code 400}（HTTP 断言见
 *       {@code controller/TradeShardingHttpTest}）；</li>
 *   <li>{@code verifyNoInteractions(sessionFactory)}：校验发生在 {@code openSession()} <b>之前</b>，
 *       连会话都没开，因此<b>不可能</b>落库/读库（这是「不落库」的最强离线证明；真实库的行数
 *       前后对比见 {@code TradeDataMysqlTest#missingCreatedAtIsRejectedWith1003AndWritesNoRow}）。</li>
 * </ol>
 *
 * <p>不连数据库、不连 Redis。</p>
 */
class OrderShardingGuardTest {

    private final SqlSessionFactory sessionFactory = mock(SqlSessionFactory.class);

    private final OrderDao orderDao = new OrderDao(sessionFactory);

    private final EscrowDao escrowDao = new EscrowDao(sessionFactory);

    @Test
    @DisplayName("order.insert 缺 createdAt → 1003，且未开过任何 session（不落库）")
    void missingCreatedAtOnOrderInsertIs1003WithoutOpeningSession() {
        OrderEntity order = order(1001L, null);

        TradeBusinessException e = assertThrows(TradeBusinessException.class, () -> orderDao.insert(order));

        assertThat(e.code()).as("1003 = PARAM_RANGE（400）").isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(e.getMessage()).contains("created_at").contains("order");
        verifyNoInteractions(sessionFactory);
    }

    @Test
    @DisplayName("escrow.insert 缺 createdAt → 1003，且未开过任何 session（不落库）")
    void missingCreatedAtOnEscrowInsertIs1003WithoutOpeningSession() {
        EscrowEntity escrow = new EscrowEntity();
        escrow.setEscrowId(9001L);
        escrow.setOrderId(8001L);
        escrow.setBuyerId(1001L);

        TradeBusinessException e = assertThrows(TradeBusinessException.class, () -> escrowDao.insert(escrow));

        assertThat(e.code()).isEqualTo(ErrorCode.PARAM_RANGE);
        verifyNoInteractions(sessionFactory);
    }

    @Test
    @DisplayName("月表查询/计数缺 createdAt 同样 1003：order.selectByOrderId / escrow.selectByOrderId / order.countByBuyer")
    void missingCreatedAtOnReadsIs1003WithoutOpeningSession() {
        assertThat(assertThrows(TradeBusinessException.class,
                () -> orderDao.selectByOrderId(8001L, 1001L, null)).code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(assertThrows(TradeBusinessException.class,
                () -> orderDao.selectPageByBuyer(1001L, null, 10, 0)).code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(assertThrows(TradeBusinessException.class,
                () -> orderDao.countByBuyer(1001L, null)).code()).isEqualTo(ErrorCode.PARAM_RANGE);
        assertThat(assertThrows(TradeBusinessException.class,
                () -> escrowDao.selectByOrderId(8001L, 1001L, null)).code()).isEqualTo(ErrorCode.PARAM_RANGE);

        verifyNoInteractions(sessionFactory);
    }

    /** 最小可插入订单（缺 createdAt 由用例显式传 null，其余列满足 NOT NULL）。 */
    private static OrderEntity order(long buyerId, LocalDateTime createdAt) {
        OrderEntity order = new OrderEntity();
        order.setOrderId(8001L);
        order.setBuyerId(buyerId);
        order.setSellerId(2001L);
        order.setItemId("item_1");
        order.setQty(1);
        order.setTotalAmount(new java.math.BigDecimal("12.30"));
        order.setFeeRate(new java.math.BigDecimal("0.0125"));
        order.setStatus("PENDING_PAYMENT");
        order.setCreatedAt(createdAt);
        return order;
    }
}