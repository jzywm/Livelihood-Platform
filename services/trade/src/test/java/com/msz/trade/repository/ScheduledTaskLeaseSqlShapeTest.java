package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 5.1 / 5.2 / 5.3 的白盒钉死：<b>抢租约的判定条件</b>与<b>扫描 SQL 的分批/阈值</b>只写在 SQL 里。
 *
 * <p><b>为什么值得单独一条用例</b>：</p>
 * <ul>
 *   <li>父裁决 G5 明令「不得用 {@code INSERT ... ON DUPLICATE KEY UPDATE} 的 affectedRows 判抢到」，
 *       并要求「行存在且 holder = 自己且 expires_at &gt; now()」写进条件/回读、过期接管写进 SQL。
 *       这类约束一旦被后人「优化」成三态推断，真库并发用例偶发红、单线程用例全绿；
 *       直接读 Mapper 注解能在提交前挡住。</li>
 *   <li>「必须分批扫描（{@code LIMIT}）、不得全表扫」与「阈值进 SQL 而不是应用层事后判断」
 *       同样只能从 SQL 形状上确认（应用层判断会让「刚创建的订单」先被扫出来再被跳过）。</li>
 * </ul>
 *
 * <p>与真库用例（{@code ScheduledTaskLeaseMysqlTest} / {@code OrderAutoFlowMysqlTest}）一静一动，
 * 互相补位：一个钉形状，一个钉行为。</p>
 */
@DisplayName("任务 5.1-5.3：租约判定与扫描 SQL 形状（G5 裁决）")
class ScheduledTaskLeaseSqlShapeTest {

    @Test
    @DisplayName("抢租约：条件更新显式写「已过期可接管 / 持有者是自己」，不用 ON DUPLICATE KEY UPDATE")
    void takeOverSqlMakesExpiryExplicit() throws Exception {
        String sql = updateSqlOf(ScheduledTaskLeaseMapper.class.getMethod("takeOver",
                String.class, String.class, long.class));

        assertThat(sql).startsWith("UPDATE scheduled_task_lease");
        assertThat(sql).contains("SET holder = #{holder}");
        assertThat(sql).as("过期接管必须显式写进 SQL（父裁决 G5）")
                .contains("expires_at <= NOW(3) OR holder = #{holder}");
        assertThat(sql).as("到期时刻由库钟推算，不传 Java 时间")
                .contains("TIMESTAMPADD(MICROSECOND, #{leaseMicros}, NOW(3))");
    }

    @Test
    @DisplayName("抢到与否的判定：行存在 && holder = 自己 && expires_at > NOW(3)（回读，不看 affectedRows）")
    void heldConditionIsReadBackFromDatabase() throws Exception {
        String sql = selectSqlOf(ScheduledTaskLeaseMapper.class.getMethod("countHeld",
                String.class, String.class));

        assertThat(sql).contains("WHERE task_name = #{taskName} AND holder = #{holder}");
        assertThat(sql).as("「行存在且持有者是自己且未过期」是唯一判据（父裁决 G5）")
                .contains("expires_at > NOW(3)");
    }

    @Test
    @DisplayName("释放只删自己的租约（DELETE ... WHERE task_name = ? AND holder = ?）")
    void releaseSqlOnlyDeletesOwnLease() throws Exception {
        Delete delete = ScheduledTaskLeaseMapper.class.getMethod("release", String.class, String.class)
                .getAnnotation(Delete.class);

        assertThat(delete).isNotNull();
        String sql = String.join(" ", delete.value());
        assertThat(sql).startsWith("DELETE FROM scheduled_task_lease");
        assertThat(sql).contains("WHERE task_name = #{taskName} AND holder = #{holder}");
    }

    @Test
    @DisplayName("租约 Mapper 全量语句里不出现 ON DUPLICATE KEY UPDATE（G5：三态 affectedRows 不可靠）")
    void noOnDuplicateKeyUpdateAnywhereInLeaseMapper() {
        List<String> statements = allStatementsOf(ScheduledTaskLeaseMapper.class);

        assertThat(statements).isNotEmpty();
        assertThat(statements).allSatisfy(sql ->
                assertThat(sql.toUpperCase()).doesNotContain("ON DUPLICATE KEY UPDATE"));
    }

    @Test
    @DisplayName("超时关单扫描：status + created_at 阈值 + ORDER BY created_at ASC + LIMIT（分批、不全表扫）")
    void pendingPaymentScanIsBoundedAndFilteredInSql() throws Exception {
        String sql = selectSqlOf(OrderMapper.class.getMethod("selectExpiredPendingPayment",
                LocalDateTime.class, LocalDateTime.class, int.class));

        assertThat(sql).contains("WHERE status = 'PENDING_PAYMENT'");
        assertThat(sql).as("阈值进 SQL：刚创建的订单根本不会被扫出来").contains("created_at <= #{deadline}");
        assertThat(sql).contains("ORDER BY created_at ASC").contains("LIMIT #{limit}");
        assertThat(sql).as("月表路由键只驱动改写，不进 WHERE")
                .doesNotContain("#{createdAt} <=").doesNotContain("createdAt = #{createdAt}");
    }

    @Test
    @DisplayName("待验收扫描：以 COALESCE(shipped_at, created_at) 判超期 + LIMIT（刚发货的不会被扫出）")
    void pendingAcceptanceScanUsesShippedAtAndLimit() throws Exception {
        String sql = selectSqlOf(OrderMapper.class.getMethod("selectExpiredPendingAcceptance",
                LocalDateTime.class, LocalDateTime.class, int.class));

        assertThat(sql).contains("WHERE status = 'PENDING_ACCEPTANCE'");
        assertThat(sql).as("进入待验收的时刻取发货时刻（created_at 兜底）")
                .contains("COALESCE(shipped_at, created_at) <= #{deadline}");
        assertThat(sql).contains("ORDER BY created_at ASC").contains("LIMIT #{limit}");
    }

    // ------------------------------------------------------------------
    // 反射工具
    // ------------------------------------------------------------------

    private static String updateSqlOf(Method method) {
        Update update = method.getAnnotation(Update.class);
        assertThat(update).as("@Update 缺失：" + method.getName()).isNotNull();
        return String.join(" ", update.value());
    }

    private static String selectSqlOf(Method method) {
        Select select = method.getAnnotation(Select.class);
        assertThat(select).as("@Select 缺失：" + method.getName()).isNotNull();
        return String.join(" ", select.value());
    }

    private static List<String> allStatementsOf(Class<?> mapper) {
        List<String> statements = new ArrayList<>();
        for (Method method : mapper.getMethods()) {
            Insert insert = method.getAnnotation(Insert.class);
            Update update = method.getAnnotation(Update.class);
            Delete delete = method.getAnnotation(Delete.class);
            Select select = method.getAnnotation(Select.class);
            if (insert != null) {
                statements.add(String.join(" ", insert.value()));
            }
            if (update != null) {
                statements.add(String.join(" ", update.value()));
            }
            if (delete != null) {
                statements.add(String.join(" ", delete.value()));
            }
            if (select != null) {
                statements.add(String.join(" ", select.value()));
            }
        }
        return statements;
    }
}