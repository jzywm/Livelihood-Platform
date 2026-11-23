package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.repository.HabitMappers;
import com.msz.profile.repository.HabitRecomputeDao;
import com.msz.profile.repository.ProfileHabitFactorMapper;
import com.msz.profile.repository.ProfileHabitMapper;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;
import java.util.function.Function;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mockito.Mockito;

/**
 * 任务 3.1 / 3.2 / 3.3 用例的仓储替身：{@link HabitRecomputeDao} 的内存实现（不连 MySQL；design D9
 * 「Service 用 Mapper/DAO 替身」）。
 *
 * <p><b>模拟的真实语义</b>：</p>
 * <ul>
 *   <li>{@code behavior_daily_agg}：按账户 + {@code stat_date} 区间过滤（与真实 SQL 的
 *       {@code WHERE account_id = ? AND stat_date BETWEEN ? AND ?} 同形）；</li>
 *   <li>{@code profile_habit}：按 {@code uk_account_habit(account_id, habit_type, topic_key)} 覆盖
 *       ——<b>整个对象替换</b>，行数不变，{@code habit_id} 变成本次写入值（模拟
 *       {@code INSERT ... ON DUPLICATE KEY UPDATE habit_id = ..., weight = ...}）；</li>
 *   <li>{@code profile_habit_factor}：按 {@code uk_account_factor(account_id, factor_code)} 同理；</li>
 *   <li>事务：{@link #inWriteTransaction} 记调用次数，工作体抛异常时不提交（本替身直接让异常冒出去，
 *       且写入是逐条 put，用例只断言失败分支「根本没进写事务」）。</li>
 * </ul>
 *
 * <p><b>不是</b>真实库替身：不校验枚举/精度，只验应用层语义（覆盖 vs 追加、原样发号、不复活）。</p>
 */
public class InMemoryHabitRecomputeDao extends HabitRecomputeDao {

    /** {@code behavior_daily_agg} 已写入行（按写入顺序）。 */
    public final List<BehaviorDailyAgg> aggRows = new ArrayList<>();

    /** {@code profile_habit} 行（键 = 账户|类型|主题键，模拟 {@code uk_account_habit}）。 */
    public final Map<String, ProfileHabit> habits = new LinkedHashMap<>();

    /** {@code profile_habit_factor} 行（键 = 账户|因素码，模拟 {@code uk_account_factor}）。 */
    public final Map<String, ProfileHabitFactor> factors = new LinkedHashMap<>();

    /** 写事务执行次数（失败分支应保持 0）。 */
    public int writeTransactions;

    /** 画像行（键 = 账户，任务 4.3：重算候选的个性化过滤输入）。 */
    public final Map<Long, Profile> profiles = new LinkedHashMap<>();

    /** 每次 upsert 收到的习惯行（按调用顺序，用于断言「AICORE 发号原样落库」）。 */
    public final List<ProfileHabit> habitUpserts = new ArrayList<>();

    /** 每次 upsert 收到的因素行（按调用顺序）。 */
    public final List<ProfileHabitFactor> factorUpserts = new ArrayList<>();

    public InMemoryHabitRecomputeDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    /** 预置一条 {@code behavior_daily_agg} 行（模拟 2.2 已经写入的日聚合）。 */
    public void seedAgg(long accountId, LocalDate statDate, String eventType, String categoryCode, int eventCount) {
        BehaviorDailyAgg agg = new BehaviorDailyAgg();
        agg.setAccountId(accountId);
        agg.setStatDate(statDate);
        agg.setEventType(eventType);
        agg.setCategoryCode(categoryCode);
        agg.setEventCount(eventCount);
        aggRows.add(agg);
    }

    /** 预置一行既有习惯（用于「不复活已停用/已删除」与「保留上一版」用例）。 */
    public void seedHabit(ProfileHabit habit) {
        habits.put(habitKey(habit.getAccountId(), habit.getHabitType(), habit.getTopicKey()), habit);
    }

    /** 预置一行既有因素。 */
    public void seedFactor(ProfileHabitFactor factor) {
        factors.put(factorKey(factor.getAccountId(), factor.getFactorCode()), factor);
    }

    /** 预置一行画像（任务 4.3：关闭个性化 / 已删除画像的账户应被重算跳过）。 */
    public void seedProfile(Profile profile) {
        profiles.put(profile.getAccountId(), profile);
    }

    @Override
    public List<Profile> profilesOf(Collection<Long> accountIds) {
        if (accountIds == null || accountIds.isEmpty()) {
            return List.of();
        }
        List<Profile> rows = new ArrayList<>(accountIds.size());
        for (Long accountId : accountIds) {
            Profile profile = accountId == null ? null : profiles.get(accountId);
            if (profile != null) {
                rows.add(profile);
            }
        }
        return List.copyOf(rows);
    }

    @Override
    public List<BehaviorDailyAgg> dailyAggWindow(long accountId, LocalDate from, LocalDate to) {
        List<BehaviorDailyAgg> rows = new ArrayList<>();
        for (BehaviorDailyAgg row : aggRows) {
            if (row.getAccountId() != accountId || row.getStatDate() == null) {
                continue;
            }
            if (row.getStatDate().isBefore(from) || row.getStatDate().isAfter(to)) {
                continue;
            }
            rows.add(row);
        }
        return List.copyOf(rows);
    }

    @Override
    public List<Long> accountsWithAgg(LocalDate from, LocalDate to) {
        TreeSet<Long> accounts = new TreeSet<>();
        for (BehaviorDailyAgg row : aggRows) {
            if (row.getStatDate() == null) {
                continue;
            }
            if (row.getStatDate().isBefore(from) || row.getStatDate().isAfter(to)) {
                continue;
            }
            accounts.add(row.getAccountId());
        }
        return List.copyOf(accounts);
    }

    @Override
    public List<ProfileHabit> habitsOf(long accountId) {
        List<ProfileHabit> rows = new ArrayList<>();
        for (ProfileHabit habit : habits.values()) {
            if (habit.getAccountId() == accountId) {
                rows.add(habit);
            }
        }
        return List.copyOf(rows);
    }

    @Override
    public List<ProfileHabitFactor> factorsOf(long accountId) {
        List<ProfileHabitFactor> rows = new ArrayList<>();
        for (ProfileHabitFactor factor : factors.values()) {
            if (factor.getAccountId() == accountId) {
                rows.add(factor);
            }
        }
        return List.copyOf(rows);
    }

    @Override
    public <T> T inWriteTransaction(Function<HabitMappers, T> work) {
        Objects.requireNonNull(work, "work");
        writeTransactions++;
        return work.apply(new HabitMappers(habitMapper(), factorMapper()));
    }

    /** 某账户某主题键的习惯行（不存在返回 null）。 */
    public ProfileHabit habit(long accountId, String habitType, String topicKey) {
        return habits.get(habitKey(accountId, habitType, topicKey));
    }

    /** 某账户某因素码的因素行（不存在返回 null）。 */
    public ProfileHabitFactor factor(long accountId, String factorCode) {
        return factors.get(factorKey(accountId, factorCode));
    }

    private ProfileHabitMapper habitMapper() {
        return new ProfileHabitMapper() {
            @Override
            public List<ProfileHabit> selectByAccount(long accountId) {
                return habitsOf(accountId);
            }

            @Override
            public int upsert(ProfileHabit habit) {
                habitUpserts.add(habit);
                String key = habitKey(habit.getAccountId(), habit.getHabitType(), habit.getTopicKey());
                boolean existed = habits.containsKey(key);
                habits.put(key, habit);
                return existed ? 2 : 1;
            }

            @Override
            public List<ProfileHabit> selectVisibleByAccount(long accountId) {
                List<ProfileHabit> visible = new ArrayList<>();
                for (ProfileHabit habit : habitsOf(accountId)) {
                    if (!"DELETED".equals(habit.getStatus())) {
                        visible.add(habit);
                    }
                }
                return List.copyOf(visible);
            }

            @Override
            public List<ProfileHabit> selectActiveByAccount(long accountId) {
                // 与真实 SQL 同口径：只返回 status = 'ACTIVE'（任务 5.1 / 裁决 R4）
                List<ProfileHabit> active = new ArrayList<>();
                for (ProfileHabit habit : habitsOf(accountId)) {
                    if ("ACTIVE".equals(habit.getStatus())) {
                        active.add(habit);
                    }
                }
                return List.copyOf(active);
            }

            @Override
            public int updateStatusByAccount(long accountId, String status,
                                             java.time.LocalDateTime updatedAt) {
                int rows = 0;
                for (ProfileHabit habit : habitsOf(accountId)) {
                    if ("DELETED".equals(habit.getStatus())) {
                        continue;
                    }
                    habit.setStatus(status);
                    habit.setUpdatedAt(updatedAt);
                    rows++;
                }
                return rows;
            }

            @Override
            public int markDeletedByAccount(long accountId, java.time.LocalDateTime deletedAt,
                                            java.time.LocalDateTime cleanupDeadline,
                                            java.time.LocalDateTime updatedAt) {
                int rows = 0;
                for (ProfileHabit habit : habitsOf(accountId)) {
                    if ("DELETED".equals(habit.getStatus())) {
                        continue;
                    }
                    habit.setStatus("DELETED");
                    habit.setDeletedAt(deletedAt);
                    habit.setCleanupDeadline(cleanupDeadline);
                    habit.setUpdatedAt(updatedAt);
                    rows++;
                }
                return rows;
            }
        };
    }

    private ProfileHabitFactorMapper factorMapper() {
        return new ProfileHabitFactorMapper() {
            @Override
            public List<ProfileHabitFactor> selectByAccount(long accountId) {
                return factorsOf(accountId);
            }

            @Override
            public int upsert(ProfileHabitFactor factor) {
                factorUpserts.add(factor);
                String key = factorKey(factor.getAccountId(), factor.getFactorCode());
                boolean existed = factors.containsKey(key);
                factors.put(key, factor);
                return existed ? 2 : 1;
            }

            @Override
            public List<ProfileHabitFactor> selectVisibleByAccount(long accountId) {
                List<ProfileHabitFactor> visible = new ArrayList<>();
                for (ProfileHabitFactor factor : factorsOf(accountId)) {
                    if (!"DELETED".equals(factor.getStatus())) {
                        visible.add(factor);
                    }
                }
                return List.copyOf(visible);
            }

            @Override
            public List<ProfileHabitFactor> selectActiveByAccount(long accountId) {
                // 与真实 SQL 同口径：只返回 status = 'ACTIVE'（任务 5.1 / 裁决 R4）
                List<ProfileHabitFactor> active = new ArrayList<>();
                for (ProfileHabitFactor factor : factorsOf(accountId)) {
                    if ("ACTIVE".equals(factor.getStatus())) {
                        active.add(factor);
                    }
                }
                return List.copyOf(active);
            }

            @Override
            public int updateStatusByAccount(long accountId, String status,
                                             java.time.LocalDateTime updatedAt) {
                int rows = 0;
                for (ProfileHabitFactor factor : factorsOf(accountId)) {
                    if ("DELETED".equals(factor.getStatus())) {
                        continue;
                    }
                    factor.setStatus(status);
                    factor.setUpdatedAt(updatedAt);
                    rows++;
                }
                return rows;
            }

            @Override
            public int markDeletedByAccount(long accountId, java.time.LocalDateTime deletedAt,
                                            java.time.LocalDateTime cleanupDeadline,
                                            java.time.LocalDateTime updatedAt) {
                int rows = 0;
                for (ProfileHabitFactor factor : factorsOf(accountId)) {
                    if ("DELETED".equals(factor.getStatus())) {
                        continue;
                    }
                    factor.setStatus("DELETED");
                    factor.setDeletedAt(deletedAt);
                    factor.setCleanupDeadline(cleanupDeadline);
                    factor.setUpdatedAt(updatedAt);
                    rows++;
                }
                return rows;
            }
        };
    }

    private static String habitKey(long accountId, String habitType, String topicKey) {
        return accountId + "|" + habitType + "|" + topicKey;
    }

    private static String factorKey(long accountId, String factorCode) {
        return accountId + "|" + factorCode;
    }
}