package com.msz.profile.repository;

import com.msz.profile.domain.support.MonthlyTableRoute;
import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileHabit;
import com.msz.profile.pojo.entity.ProfileHabitFactor;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.TreeSet;
import java.util.function.Function;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * 习惯重算的数据访问：读 {@code behavior_daily_agg} 窗口 → 写 {@code profile_habit} /
 * {@code profile_habit_factor}（任务 3.1；design D3 / D4）。
 *
 * <p><b>跨月读</b>：{@code behavior_daily_agg} 按月分表，一条 SQL 只能命中一张物理表，故
 * {@link #dailyAggWindow} 用 {@link MonthlyTableRoute#monthsInWindow} 枚举窗口内年月、逐月发查询，
 * 并把日期区间夹紧到该月内。<b>不另写一套路由</b>：月表名与窗口判定都来自既有的
 * {@code MonthlyTableRoute} 与 {@code _common} 的 {@code MonthlyShardingInterceptor}。</p>
 *
 * <p><b>写事务</b>：{@link #inWriteTransaction} 与 {@code BehaviorEventDao#inTransaction} 同口径——
 * 一次 {@code SqlSession}、正常返回后 {@code commit}，工作体抛异常即回滚。</p>
 *
 * <p><b>非 final</b>：与仓内其余 {@code XxxDao} 一致，便于测试替身继承（接口形态会违反 G-07
 * 「{@code repository/} 下接口名以 Mapper 结尾」）。</p>
 */
public class HabitRecomputeDao {

    private final SqlSessionFactory sessionFactory;

    public HabitRecomputeDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 读一个账户在 {@code [from, to]} 内的行为日聚合行（跨月自动逐月查询）。
     *
     * @param accountId 账户 ID
     * @param from      起始统计日（含）
     * @param to        结束统计日（含）
     * @return 聚合行（按月表顺序拼接，每月内按 {@code stat_date} 升序）；窗口外或无数据返回空列表
     */
    public List<BehaviorDailyAgg> dailyAggWindow(long accountId, LocalDate from, LocalDate to) {
        List<YearMonth> months = MonthlyTableRoute.monthsInWindow(from, to);
        if (months.isEmpty()) {
            return List.of();
        }
        try (SqlSession session = sessionFactory.openSession()) {
            HabitDailyAggMapper mapper = session.getMapper(HabitDailyAggMapper.class);
            List<BehaviorDailyAgg> rows = new ArrayList<>();
            for (YearMonth month : months) {
                LocalDate monthFirst = month.atDay(1);
                LocalDate chunkFrom = from.isAfter(monthFirst) ? from : monthFirst;
                LocalDate monthLast = month.atEndOfMonth();
                LocalDate chunkTo = to.isBefore(monthLast) ? to : monthLast;
                rows.addAll(mapper.selectWindow(accountId, chunkFrom, chunkTo, chunkFrom.atStartOfDay()));
            }
            return List.copyOf(rows);
        }
    }

    /**
     * 读 {@code [from, to]} 内「有行为聚合行的账户」清单（待重算账户来源）。
     *
     * <p><b>为什么账户来自 {@code behavior_daily_agg}</b>：PROFILE 没有「账户表」（账户主数据在 ACC，
     * 本服务不复制）。习惯的输入就是日聚合，所以「窗口内有聚合行」正是「待重算」的定义；没有数据的
     * 账户不重算（不调 AICORE、不动上一版结论）。</p>
     *
     * @param from 起始统计日（含）
     * @param to   结束统计日（含）
     * @return 账户 ID（去重升序）；窗口外或无数据返回空列表
     */
    public List<Long> accountsWithAgg(LocalDate from, LocalDate to) {
        List<YearMonth> months = MonthlyTableRoute.monthsInWindow(from, to);
        if (months.isEmpty()) {
            return List.of();
        }
        try (SqlSession session = sessionFactory.openSession()) {
            HabitDailyAggMapper mapper = session.getMapper(HabitDailyAggMapper.class);
            TreeSet<Long> accounts = new TreeSet<>();
            for (YearMonth month : months) {
                LocalDate monthFirst = month.atDay(1);
                LocalDate chunkFrom = from.isAfter(monthFirst) ? from : monthFirst;
                LocalDate monthLast = month.atEndOfMonth();
                LocalDate chunkTo = to.isBefore(monthLast) ? to : monthLast;
                accounts.addAll(mapper.selectAccounts(chunkFrom, chunkTo, chunkFrom.atStartOfDay()));
            }
            return List.copyOf(accounts);
        }
    }

    /**
     * 按账户批量读画像行（重算候选的个性化过滤输入，任务 4.3 / R4）。
     *
     * <p><b>为什么由数据层批量取、由应用层判</b>：判据（{@code auth_status=ENABLED} 且
     * {@code status=ACTIVE} 才算可用于个性化）是应用层口径，数据层只负责把行取回来——
     * 避免 SQL 里散落业务规则。查询按 {@code account_id} 逐条点查（账户数即候选数，
     * 批任务本身每账户都要调一次 AICORE，这点读放大可接受，且复用唯一查询口径
     * {@code ProfileMapper#selectByAccountId}）。</p>
     *
     * @param accountIds 候选账户 ID（可空）
     * @return 存在的画像行（顺序同入参；无画像行的账户不出现在结果里）
     */
    public List<Profile> profilesOf(Collection<Long> accountIds) {
        if (accountIds == null || accountIds.isEmpty()) {
            return List.of();
        }
        try (SqlSession session = sessionFactory.openSession()) {
            ProfileMapper mapper = session.getMapper(ProfileMapper.class);
            List<Profile> rows = new ArrayList<>(accountIds.size());
            for (Long accountId : accountIds) {
                if (accountId == null) {
                    continue;
                }
                Profile profile = mapper.selectByAccountId(accountId);
                if (profile != null) {
                    rows.add(profile);
                }
            }
            return List.copyOf(rows);
        }
    }

    /**
     * 读一个账户的全部习惯行（含非 {@code ACTIVE}；覆盖判定在应用层）。
     *
     * @param accountId 账户 ID
     * @return 习惯行（无数据返回空列表）
     */
    public List<ProfileHabit> habitsOf(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return List.copyOf(session.getMapper(ProfileHabitMapper.class).selectByAccount(accountId));
        }
    }

    /**
     * 读一个账户的全部因素行（含非 {@code ACTIVE}；覆盖判定在应用层）。
     *
     * @param accountId 账户 ID
     * @return 因素行（无数据返回空列表）
     */
    public List<ProfileHabitFactor> factorsOf(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return List.copyOf(session.getMapper(ProfileHabitFactorMapper.class).selectByAccount(accountId));
        }
    }

    /**
     * 在同一事务内覆盖写习惯与因素。
     *
     * @param work 事务体（按唯一键 upsert 两类行）
     * @param <T>  返回值类型
     * @return {@code work} 的返回值
     */
    public <T> T inWriteTransaction(Function<HabitMappers, T> work) {
        Objects.requireNonNull(work, "work");
        try (SqlSession session = sessionFactory.openSession()) {
            T result = work.apply(new HabitMappers(
                    session.getMapper(ProfileHabitMapper.class),
                    session.getMapper(ProfileHabitFactorMapper.class)));
            session.commit();
            return result;
        }
    }
}