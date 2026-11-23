package com.msz.profile.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.msz.common.sharding.ShardingKey;
import com.msz.profile.infrastructure.crypto.AesGcmCipher;
import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import javax.sql.DataSource;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.1 / R7 验收：习惯两张主表与日聚合只读 Mapper 的 SQL 口径（不连库）。
 *
 * <p><b>为什么要有这组断言</b>：应用层用例只能证明「哪些行被交给 Mapper」，证不了「SQL 里到底更新了
 * 哪些列」。R7「重算不复活已停用/已删除」的最后一公里就在这里——{@code ON DUPLICATE KEY UPDATE}
 * 的列白名单不含 {@code status} / {@code deleted_at} / {@code cleanup_deadline}，
 * 也不把 {@code first_seen_at} 冲掉；{@code habit_id} / {@code factor_id} 必须真的被更新成 AICORE
 * 本次下发值（否则重算换号会被唯一键卡住）。</p>
 *
 * <p>同时断言日聚合查询写的是<b>裸表名</b>（交给 {@code MonthlyShardingInterceptor} 改写），
 * 不手写 {@code _YYYYMM} 后缀（不另造一套路由）。</p>
 */
class HabitMapperSqlTest {

    @Test
    @DisplayName("profile_habit upsert：按 uk 覆盖、更新 habit_id 与权重，但不碰 status/deleted_at/cleanup_deadline/first_seen_at")
    void habitUpsertSqlKeepsLifecycleColumnsUntouched() throws NoSuchMethodException {
        String sql = String.join(" ", ProfileHabitMapper.class
                .getMethod("upsert", com.msz.profile.pojo.entity.ProfileHabit.class)
                .getAnnotation(Insert.class).value());

        assertThat(sql).contains("INSERT INTO profile_habit");
        assertThat(sql).as("覆盖写靠唯一键 uk_account_habit 触发 ON DUPLICATE KEY UPDATE")
                .contains("ON DUPLICATE KEY UPDATE");
        assertThat(sql).as("habit_id 必须被替换成 AICORE 本次下发值（design D4：不重新发号、不留多版本）")
                .contains("habit_id = #{habit.habitId}");
        assertThat(sql).contains("weight = #{habit.weight}");
        assertThat(sql).contains("last_seen_at = #{habit.lastSeenAt}");
        assertThat(sql).as("R7：UPDATE 列白名单不含生命周期列").doesNotContain(
                "status =", "deleted_at =", "cleanup_deadline =", "first_seen_at =");
    }

    @Test
    @DisplayName("profile_habit_factor upsert：更新 factor_id 与权重，但不碰 status/deleted_at/cleanup_deadline")
    void factorUpsertSqlKeepsLifecycleColumnsUntouched() throws NoSuchMethodException {
        String sql = String.join(" ", ProfileHabitFactorMapper.class
                .getMethod("upsert", com.msz.profile.pojo.entity.ProfileHabitFactor.class)
                .getAnnotation(Insert.class).value());

        assertThat(sql).contains("INSERT INTO profile_habit_factor", "ON DUPLICATE KEY UPDATE");
        assertThat(sql).contains("factor_id = #{factor.factorId}");
        assertThat(sql).contains("last_evidence_at = #{factor.lastEvidenceAt}");
        assertThat(sql).doesNotContain("status =", "deleted_at =", "cleanup_deadline =");
    }

    @Test
    @DisplayName("日聚合只读查询写裸表名（交给按月分表拦截器），路由键是 statDate")
    void dailyAggQueriesRouteByStatDate() throws NoSuchMethodException {
        Select window = HabitDailyAggMapper.class.getMethod("selectWindow", long.class,
                java.time.LocalDate.class, java.time.LocalDate.class, java.time.LocalDateTime.class)
                .getAnnotation(Select.class);
        Select accounts = HabitDailyAggMapper.class.getMethod("selectAccounts",
                java.time.LocalDate.class, java.time.LocalDate.class, java.time.LocalDateTime.class)
                .getAnnotation(Select.class);
        ShardingKey windowKey = HabitDailyAggMapper.class.getMethod("selectWindow", long.class,
                java.time.LocalDate.class, java.time.LocalDate.class, java.time.LocalDateTime.class)
                .getAnnotation(ShardingKey.class);

        assertThat(join(window)).contains("FROM behavior_daily_agg ")
                .as("不得手写月表后缀，路由由拦截器负责").doesNotContain("behavior_daily_agg_20");
        assertThat(join(accounts)).contains("FROM behavior_daily_agg ").contains("DISTINCT account_id");
        assertThat(windowKey).isNotNull();
        assertThat(windowKey.createdAtField()).as("聚合表路由键是 stat_date").isEqualTo("statDate");
        assertThat(windowKey.accountIdField()).isEqualTo("accountId");
    }

    @Test
    @DisplayName("内部读投影的只读查询：两张表都在 SQL 里只取 status = 'ACTIVE'（任务 5.1 / R4 纵深防御）")
    void internalReadQueriesOnlySelectActiveRows() throws NoSuchMethodException {
        Select habits = ProfileHabitMapper.class.getMethod("selectActiveByAccount", long.class)
                .getAnnotation(Select.class);
        Select factors = ProfileHabitFactorMapper.class.getMethod("selectActiveByAccount", long.class)
                .getAnnotation(Select.class);

        assertThat(join(habits)).contains("FROM profile_habit ")
                .contains("status = 'ACTIVE'")
                .as("不看 DISABLED / DELETED：关闭个性化与清除习惯的行不得进 weights[]")
                .doesNotContain("status <> 'DELETED'");
        assertThat(join(factors)).contains("FROM profile_habit_factor ")
                .contains("status = 'ACTIVE'")
                .doesNotContain("status <> 'DELETED'");
    }

    @Test
    @DisplayName("装配：3 个新 Mapper 已注册进共享工厂，注解 SQL 可解析（等价启动期绑定检查）")
    void newMappersAreRegistered() {
        DataSource dataSource = mock(DataSource.class);
        AesGcmCipher cipher = mock(AesGcmCipher.class);
        SqlSessionFactory factory = new ProfileDaoSupport(new EncryptedStringTypeHandler(cipher)).factory(dataSource);
        org.apache.ibatis.session.Configuration configuration = factory.getConfiguration();

        assertThat(configuration.hasMapper(HabitDailyAggMapper.class)).isTrue();
        assertThat(configuration.hasMapper(ProfileHabitMapper.class)).isTrue();
        assertThat(configuration.hasMapper(ProfileHabitFactorMapper.class)).isTrue();
        assertThat(configuration.getMappedStatementNames())
                .anyMatch(name -> name.contains("ProfileHabitMapper.upsert"))
                .anyMatch(name -> name.contains("HabitDailyAggMapper.selectWindow"));
    }

    private static String join(Select select) {
        return String.join(" ", select.value());
    }
}