package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Ruling 4 的白盒钉死：状态流转 SQL 必须是<b>条件更新</b>
 * （{@code UPDATE ... WHERE order_id = ? AND status = <期望旧值>}），
 * 且关键字大写（避免月表改写器把 SQL 关键字误当裸表名 {@code order}）。
 *
 * <p>为什么这类断言值得存在：如果实现被改成「先 SELECT 判断、再无条件 UPDATE」，
 * 单线程用例全绿、并发用例偶发红；本条直接读 Mapper 注解，任何放宽 WHERE 的改动都会红在
 * 提交前。与真库用例（{@code OrderCommandMysqlTest.conditionalUpdateOnlyAffectsExpectedStatusRow}）
 * 一静一动，互相补位。</p>
 */
@DisplayName("Ruling 4：条件更新 SQL 形状（WHERE status = 期望旧值，关键字大写）")
class OrderStatusSqlShapeTest {

    @Test
    @DisplayName("订单状态更新：UPDATE ... SET status = ? WHERE order_id = ? AND status = 期望旧值")
    void orderStatusUpdateIsConditional() throws Exception {
        String sql = sqlOf(OrderMapper.class.getMethod("updateStatus",
                long.class, String.class, String.class, LocalDateTime.class));

        assertThat(sql).startsWith("UPDATE");
        assertThat(sql).contains("SET status = #{targetStatus}");
        assertThat(sql).contains("WHERE order_id = #{orderId} AND status = #{expectedStatus}");
        assertThat(sql).as("SQL 关键字必须大写（月表改写器大小写敏感）")
                .doesNotContain("update `order`").doesNotContain("where order_id");
    }

    @Test
    @DisplayName("发货更新：status 与 shipped_at 同一条条件 UPDATE 写入")
    void shippedUpdateIsConditionalAndWritesShippedAt() throws Exception {
        String sql = sqlOf(OrderMapper.class.getMethod("updateStatusWithShippedAt",
                long.class, String.class, String.class, LocalDateTime.class, LocalDateTime.class));

        assertThat(sql).startsWith("UPDATE");
        assertThat(sql).contains("SET status = #{targetStatus}, shipped_at = #{shippedAt}");
        assertThat(sql).contains("WHERE order_id = #{orderId} AND status = #{expectedStatus}");
    }

    @Test
    @DisplayName("托管释放：UPDATE escrow SET status = ? WHERE order_id = ? AND status = 期望旧值")
    void escrowStatusUpdateIsConditional() throws Exception {
        String sql = sqlOf(EscrowMapper.class.getMethod("updateStatusByOrderId",
                long.class, String.class, String.class, long.class, LocalDateTime.class));

        assertThat(sql).startsWith("UPDATE escrow");
        assertThat(sql).contains("WHERE order_id = #{orderId} AND status = #{expectedStatus}");
    }

    @Test
    @DisplayName("月表定位点查不带买家条件（越权判定在应用层按订单行做），且不出现小写 ORDER BY")
    void monthLookupDoesNotFilterByBuyerAndUsesUppercaseKeywords() throws Exception {
        String sql = selectSqlOf(OrderMapper.class.getMethod("selectByOrderIdOnly",
                long.class, LocalDateTime.class));

        assertThat(sql).endsWith("WHERE order_id = #{orderId}");
        assertThat(sql).doesNotContain("AND buyer_id");
        assertThat(sql).doesNotContain("order by").doesNotContain("select ");
    }

    @Test
    @DisplayName("时间轴排序：ORDER BY occurred_at ASC, event_id ASC（同一时刻按事件号稳定升序）")
    void timelineOrderIsStableByEventId() throws Exception {
        String sql = selectSqlOf(OrderEventMapper.class.getMethod(
                "selectByOrderIdOrderByOccurredAt", long.class));

        assertThat(sql).contains("ORDER BY occurred_at ASC, event_id ASC");
    }

    private static String selectSqlOf(java.lang.reflect.Method method) {
        org.apache.ibatis.annotations.Select select =
                method.getAnnotation(org.apache.ibatis.annotations.Select.class);
        assertThat(select).as("@Select 缺失：" + method.getName()).isNotNull();
        return String.join(" ", select.value());
    }

    private static String sqlOf(java.lang.reflect.Method method) {
        Update update = method.getAnnotation(Update.class);
        assertThat(update).as("@Update 缺失：" + method.getName()).isNotNull();
        return String.join(" ", update.value());
    }
}