package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import com.msz.profile.pojo.entity.BehaviorEvent;
import com.msz.profile.repository.BehaviorDailyAggMapper;
import com.msz.profile.repository.BehaviorEventDao;
import com.msz.profile.repository.BehaviorEventMapper;
import com.msz.profile.repository.BehaviorEventMappers;
import java.sql.SQLIntegrityConstraintViolationException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mockito.Mockito;

/**
 * 任务 2.2 / 2.3 用例的仓储替身：{@link BehaviorEventDao} 的内存实现（不连 MySQL；design D9
 * 「Service 用 Mapper 替身测幂等」）。
 *
 * <p><b>模拟的真实语义</b>：</p>
 * <ul>
 *   <li>{@code behavior_event}：按 {@code (account_id, source_event_id)} 唯一（{@code uk_account_source_event}），
 *       重复插入抛 {@link PersistenceException} 包裹的 {@link SQLIntegrityConstraintViolationException}；</li>
 *   <li>{@code behavior_daily_agg}：按 {@code (account_id, stat_date, event_type, category_code)} 唯一
 *       （{@code uk_agg}），命中时<b>覆盖原行</b>并累加 {@code event_count}；</li>
 *   <li>事务：{@link #inTransaction} 记录调用次数；{@link #failWithDuplicateKey} 置 true 时模拟
 *       「判重与插入之间被另一请求抢先」的并发唯一键冲突。</li>
 * </ul>
 *
 * <p>本类不改变 {@link BehaviorEventMappers} 的调用形状，因此 Service 的判重/累加分支是端到端可验的。</p>
 */
public class InMemoryBehaviorEventDao extends BehaviorEventDao {

    /** {@code behavior_event} 已写入行（按写入顺序）。 */
    public final List<BehaviorEvent> events = new ArrayList<>();

    /** {@code behavior_daily_agg} 已写入行（键 = 账户|日|类型|品类，模拟 {@code uk_agg}）。 */
    public final Map<String, BehaviorDailyAgg> aggs = new LinkedHashMap<>();

    /** 每次 upsert 收到的路由参数（{@code stat_date} 的 UTC 零点，断言按月路由键用）。 */
    public final List<LocalDateTime> shardRouteKeys = new ArrayList<>();

    /** 事务体执行次数（每次 {@code ingest} 应恰好 1 次）。 */
    public int transactions;

    /** 置 true 后事务体直接抛「并发唯一键冲突」，模拟两条相同 {@code eventId} 的请求并行。 */
    public boolean failWithDuplicateKey;

    public InMemoryBehaviorEventDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    @Override
    public <T> T inTransaction(Function<BehaviorEventMappers, T> work) {
        transactions++;
        if (failWithDuplicateKey) {
            throw new PersistenceException(
                    new SQLIntegrityConstraintViolationException(
                            "Duplicate entry for key 'uk_account_source_event'"));
        }
        return work.apply(new BehaviorEventMappers(new FakeEventMapper(), new FakeAggMapper()));
    }

    /** 行为事件行数（断言「重复提交仍为 1 行」）。 */
    public int eventRows() {
        return events.size();
    }

    /** 日聚合行数（断言「同一窗口只有一行」）。 */
    public int aggRows() {
        return aggs.size();
    }

    /** 取唯一聚合行的 {@code event_count}（断言「计数是累计值而不是新增行」）。 */
    public int aggEventCount(long accountId, LocalDate statDate, String eventType, String categoryCode) {
        BehaviorDailyAgg agg = aggs.get(aggKey(accountId, statDate, eventType, categoryCode));
        return agg == null ? 0 : agg.getEventCount();
    }

    /** 取唯一聚合行（不存在返回 null）。 */
    public BehaviorDailyAgg aggOf(long accountId, LocalDate statDate, String eventType, String categoryCode) {
        return aggs.get(aggKey(accountId, statDate, eventType, categoryCode));
    }

    private static String aggKey(long accountId, LocalDate statDate, String eventType, String categoryCode) {
        return accountId + "|" + statDate + "|" + eventType + "|" + categoryCode;
    }

    /** {@code behavior_event} Mapper 的内存实现（判重 + 只增，唯一键冲突按真实异常抛）。 */
    private final class FakeEventMapper implements BehaviorEventMapper {

        @Override
        public BehaviorEvent selectBySourceEventId(long accountId, String sourceEventId,
                                                   LocalDateTime createdAt) {
            // 内存替身只有「一张表」：忽略月份路由，按 (accountId, sourceEventId) 全量判重
            return events.stream()
                    .filter(row -> row.getAccountId() == accountId
                            && row.getSourceEventId().equals(sourceEventId))
                    .findFirst()
                    .orElse(null);
        }

        @Override
        public int insert(BehaviorEvent event) {
            if (selectBySourceEventId(event.getAccountId(), event.getSourceEventId(),
                    event.getCreatedAt()) != null) {
                throw new PersistenceException(new SQLIntegrityConstraintViolationException(
                        "Duplicate entry for key 'uk_account_source_event'"));
            }
            events.add(event);
            return 1;
        }
    }

    /** {@code behavior_daily_agg} Mapper 的内存实现（{@code uk_agg} 命中即覆盖累加）。 */
    private final class FakeAggMapper implements BehaviorDailyAggMapper {

        @Override
        public int upsert(BehaviorDailyAgg agg, LocalDateTime statDate) {
            shardRouteKeys.add(statDate);
            String key = aggKey(agg.getAccountId(), agg.getStatDate(), agg.getEventType(),
                    agg.getCategoryCode());
            BehaviorDailyAgg existing = aggs.get(key);
            if (existing == null) {
                aggs.put(key, copyOf(agg));
                return 1;
            }
            // 与 SQL 的 ON DUPLICATE KEY UPDATE 同语义：event_count 累加、aggregated_at 刷新，
            // agg_id 与其余列保持首次写入的值
            existing.setEventCount(existing.getEventCount() + agg.getEventCount());
            existing.setAggregatedAt(agg.getAggregatedAt());
            return 2;
        }
    }

    private static BehaviorDailyAgg copyOf(BehaviorDailyAgg source) {
        BehaviorDailyAgg copy = new BehaviorDailyAgg();
        copy.setAggId(source.getAggId());
        copy.setAccountId(source.getAccountId());
        copy.setStatDate(source.getStatDate());
        copy.setEventType(source.getEventType());
        copy.setCategoryCode(source.getCategoryCode());
        copy.setEventCount(source.getEventCount());
        copy.setDwellSeconds(source.getDwellSeconds());
        copy.setPriceSum(source.getPriceSum());
        copy.setPriceBand(source.getPriceBand());
        copy.setFactorSnapshot(source.getFactorSnapshot());
        copy.setAggregatedAt(source.getAggregatedAt());
        return copy;
    }
}