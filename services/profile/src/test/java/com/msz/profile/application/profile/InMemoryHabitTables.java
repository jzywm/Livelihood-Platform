package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import com.msz.profile.repository.ProfileHabitFactorMapper;
import com.msz.profile.repository.ProfileHabitMapper;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 习惯两张主表（{@code profile_habit} / {@code profile_habit_factor}）的内存替身（任务 4.x 用例共用）。
 *
 * <p><b>模拟的真实语义</b></p>
 * <ul>
 *   <li>{@code selectVisibleByAccount}：排除 {@code DELETED}、保留 {@code DISABLED}，按真实 SQL 的
 *       排序（习惯 {@code habit_type} 升序 + {@code weight} 降序；因素 {@code weight} 降序）；</li>
 *   <li>{@code updateStatusByAccount} / {@code markDeletedByAccount}：只命中未 {@code DELETED} 的行，
 *       已删除的行不再更新（重复清除不顺延 30 天）；</li>
 *   <li>更新一律用<b>替换对象</b>而不是原地改字段——这样 {@link #snapshot()} 只需浅拷贝 Map 即可实现
 *       「审计失败回滚」断言（调用方拿到的是新对象，快照里的旧对象没有被改）。</li>
 * </ul>
 *
 * <p>不是真实库替身：不校验枚举与 decimal 精度，只验应用层语义（可见性、停用、软删与期限）。</p>
 */
public class InMemoryHabitTables {

    /** {@code profile_habit} 行（键 = 账户|类型|主题键，模拟 {@code uk_account_habit}）。 */
    public final Map<String, ProfileHabit> habits = new LinkedHashMap<>();

    /** {@code profile_habit_factor} 行（键 = 账户|因素码，模拟 {@code uk_account_factor}）。 */
    public final Map<String, ProfileHabitFactor> factors = new LinkedHashMap<>();

    /** 习惯 Mapper 替身（交给 {@code ProfileMappers}）。 */
    public ProfileHabitMapper habitMapper() {
        return new FakeHabitMapper();
    }

    /** 因素 Mapper 替身（交给 {@code ProfileMappers}）。 */
    public ProfileHabitFactorMapper factorMapper() {
        return new FakeFactorMapper();
    }

    /** 预置一行习惯（覆盖同键旧值）。 */
    public void seedHabit(ProfileHabit habit) {
        habits.put(habitKey(habit.getAccountId(), habit.getHabitType(), habit.getTopicKey()), habit);
    }

    /** 预置一行因素（覆盖同键旧值）。 */
    public void seedFactor(ProfileHabitFactor factor) {
        factors.put(factorKey(factor.getAccountId(), factor.getFactorCode()), factor);
    }

    /** 某账户某主题键的习惯行（不存在返回 {@code null}）。 */
    public ProfileHabit habit(long accountId, String habitType, String topicKey) {
        return habits.get(habitKey(accountId, habitType, topicKey));
    }

    /** 某账户某因素码的因素行（不存在返回 {@code null}）。 */
    public ProfileHabitFactor factor(long accountId, String factorCode) {
        return factors.get(factorKey(accountId, factorCode));
    }

    /** 事务回滚用的快照（Map 浅拷贝；本类的更新都是替换对象，浅拷贝即足够）。 */
    public Snapshot snapshot() {
        return new Snapshot(new LinkedHashMap<>(habits), new LinkedHashMap<>(factors));
    }

    /** 恢复到快照（模拟 {@code SqlSession} 未 commit 即关闭）。 */
    public void restore(Snapshot snapshot) {
        habits.clear();
        habits.putAll(snapshot.habits());
        factors.clear();
        factors.putAll(snapshot.factors());
    }

    private List<ProfileHabit> habitsOf(long accountId) {
        List<ProfileHabit> rows = new ArrayList<>();
        for (ProfileHabit habit : habits.values()) {
            if (habit.getAccountId() == accountId) {
                rows.add(habit);
            }
        }
        return List.copyOf(rows);
    }

    private List<ProfileHabitFactor> factorsOf(long accountId) {
        List<ProfileHabitFactor> rows = new ArrayList<>();
        for (ProfileHabitFactor factor : factors.values()) {
            if (factor.getAccountId() == accountId) {
                rows.add(factor);
            }
        }
        return List.copyOf(rows);
    }

    private final class FakeHabitMapper implements ProfileHabitMapper {

        @Override
        public List<ProfileHabit> selectByAccount(long accountId) {
            return habitsOf(accountId);
        }

        @Override
        public int upsert(ProfileHabit habit) {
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
            visible.sort(Comparator
                    .comparing(ProfileHabit::getHabitType, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(ProfileHabit::getWeight,
                            Comparator.nullsLast(Comparator.reverseOrder())));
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
            active.sort(Comparator
                    .comparing(ProfileHabit::getHabitType, Comparator.nullsLast(Comparator.naturalOrder()))
                    .thenComparing(ProfileHabit::getWeight,
                            Comparator.nullsLast(Comparator.reverseOrder())));
            return List.copyOf(active);
        }

        @Override
        public int updateStatusByAccount(long accountId, String status, LocalDateTime updatedAt) {
            int rows = 0;
            for (ProfileHabit habit : habitsOf(accountId)) {
                if ("DELETED".equals(habit.getStatus())) {
                    continue;
                }
                habits.put(habitKey(accountId, habit.getHabitType(), habit.getTopicKey()),
                        copyWith(habit, status, habit.getDeletedAt(), habit.getCleanupDeadline(), updatedAt));
                rows++;
            }
            return rows;
        }

        @Override
        public int markDeletedByAccount(long accountId, LocalDateTime deletedAt,
                                        LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
            int rows = 0;
            for (ProfileHabit habit : habitsOf(accountId)) {
                if ("DELETED".equals(habit.getStatus())) {
                    continue;
                }
                habits.put(habitKey(accountId, habit.getHabitType(), habit.getTopicKey()),
                        copyWith(habit, "DELETED", deletedAt, cleanupDeadline, updatedAt));
                rows++;
            }
            return rows;
        }
    }

    private final class FakeFactorMapper implements ProfileHabitFactorMapper {

        @Override
        public List<ProfileHabitFactor> selectByAccount(long accountId) {
            return factorsOf(accountId);
        }

        @Override
        public int upsert(ProfileHabitFactor factor) {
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
            visible.sort(Comparator.comparing(ProfileHabitFactor::getWeight,
                    Comparator.nullsLast(Comparator.reverseOrder())));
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
            active.sort(Comparator.comparing(ProfileHabitFactor::getWeight,
                    Comparator.nullsLast(Comparator.reverseOrder())));
            return List.copyOf(active);
        }

        @Override
        public int updateStatusByAccount(long accountId, String status, LocalDateTime updatedAt) {
            int rows = 0;
            for (ProfileHabitFactor factor : factorsOf(accountId)) {
                if ("DELETED".equals(factor.getStatus())) {
                    continue;
                }
                factors.put(factorKey(accountId, factor.getFactorCode()),
                        copyWith(factor, status, factor.getDeletedAt(), factor.getCleanupDeadline(), updatedAt));
                rows++;
            }
            return rows;
        }

        @Override
        public int markDeletedByAccount(long accountId, LocalDateTime deletedAt,
                                        LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
            int rows = 0;
            for (ProfileHabitFactor factor : factorsOf(accountId)) {
                if ("DELETED".equals(factor.getStatus())) {
                    continue;
                }
                factors.put(factorKey(accountId, factor.getFactorCode()),
                        copyWith(factor, "DELETED", deletedAt, cleanupDeadline, updatedAt));
                rows++;
            }
            return rows;
        }
    }

    /** 习惯行替换式复制（除状态与删除列、更新时间外，其余列原样保留）。 */
    private static ProfileHabit copyWith(ProfileHabit source, String status, LocalDateTime deletedAt,
                                         LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
        ProfileHabit copy = new ProfileHabit();
        copy.setHabitId(source.getHabitId());
        copy.setAccountId(source.getAccountId());
        copy.setHabitType(source.getHabitType());
        copy.setTopicKey(source.getTopicKey());
        copy.setWeight(source.getWeight());
        copy.setConfidence(source.getConfidence());
        copy.setSampleCount(source.getSampleCount());
        copy.setSampleSource(source.getSampleSource());
        copy.setEvidence(source.getEvidence());
        copy.setStatus(status);
        copy.setFirstSeenAt(source.getFirstSeenAt());
        copy.setLastSeenAt(source.getLastSeenAt());
        copy.setDeletedAt(deletedAt);
        copy.setCleanupDeadline(cleanupDeadline);
        copy.setUpdatedAt(updatedAt);
        return copy;
    }

    /** 因素行替换式复制（口径同上）。 */
    private static ProfileHabitFactor copyWith(ProfileHabitFactor source, String status,
                                               LocalDateTime deletedAt, LocalDateTime cleanupDeadline,
                                               LocalDateTime updatedAt) {
        ProfileHabitFactor copy = new ProfileHabitFactor();
        copy.setFactorId(source.getFactorId());
        copy.setAccountId(source.getAccountId());
        copy.setFactorCode(source.getFactorCode());
        copy.setWeight(source.getWeight());
        copy.setSampleCount(source.getSampleCount());
        copy.setConfidence(source.getConfidence());
        copy.setEvidence(source.getEvidence());
        copy.setFactorsJson(source.getFactorsJson());
        copy.setStatus(status);
        copy.setLastEvidenceAt(source.getLastEvidenceAt());
        copy.setDeletedAt(deletedAt);
        copy.setCleanupDeadline(cleanupDeadline);
        copy.setUpdatedAt(updatedAt);
        return copy;
    }

    private static String habitKey(long accountId, String habitType, String topicKey) {
        return accountId + "|" + habitType + "|" + topicKey;
    }

    private static String factorKey(long accountId, String factorCode) {
        return accountId + "|" + factorCode;
    }

    /**
     * 习惯两张表的回滚快照。
     *
     * @param habits  快照时的习惯 Map
     * @param factors 快照时的因素 Map
     */
    public record Snapshot(Map<String, ProfileHabit> habits, Map<String, ProfileHabitFactor> factors) {
    }
}