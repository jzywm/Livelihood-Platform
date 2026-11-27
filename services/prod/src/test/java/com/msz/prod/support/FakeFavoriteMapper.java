package com.msz.prod.support;

import com.msz.prod.pojo.entity.FavoriteEntity;
import com.msz.prod.repository.FavoriteMapper;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

/**
 * {@link FavoriteMapper} 的测试替身（不连数据库）：按 {@code createdAt} 的 <b>UTC 月份</b>模拟
 * {@code favorite_YYYYMM} 月表，语义与真实注解 SQL 对齐——{@code account_id} 等值剪枝、
 * {@code (created_at DESC, favorite_id DESC)} 排序、{@code uk_account_target} 同月唯一。
 *
 * <p>与生产路径同形：用例传入的 {@code createdAt} 只用于<b>选月表</b>（真实拦截器按它改写表名），
 * 不是 WHERE 条件；因此本替身用 {@code createdAt} 决定读哪张月表，再按 {@code account_id} /
 * {@code target_type} 等值过滤。每次调用都记入 {@link #selectCalls()} / {@link #countCalls()}，
 * 供「跨月各一次单表查询」的断言使用。</p>
 */
public final class FakeFavoriteMapper implements FavoriteMapper {

    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyyMM");

    /** 月表：key 为 {@code yyyyMM}，value 为该表的行（插入顺序）。 */
    private final Map<String, List<FavoriteEntity>> tables = new LinkedHashMap<>();

    private final List<InsertCall> inserts = new ArrayList<>();

    private final List<SelectCall> selects = new ArrayList<>();

    private final List<CountCall> counts = new ArrayList<>();

    private final AtomicLong seedSequence = new AtomicLong(1L);

    /** 预置一行收藏（绕过唯一键，用于构造跨月/跨账号数据）。 */
    public FakeFavoriteMapper seed(long accountId, String targetType, String targetId, String name,
                                   Instant createdAt) {
        FavoriteEntity row = new FavoriteEntity();
        row.setFavoriteId(String.format("fav_seed_%04d", seedSequence.getAndIncrement()));
        row.setAccountId(accountId);
        row.setTargetType(targetType);
        row.setTargetId(targetId);
        row.setName(name);
        row.setCreatedAt(createdAt);
        table(createdAt).add(row);
        return this;
    }

    /** 全部月表的行数之和。 */
    public int rowCount() {
        return tables.values().stream().mapToInt(List::size).sum();
    }

    /** 已插入的调用记录（按调用顺序）。 */
    public synchronized List<InsertCall> inserts() {
        return List.copyOf(inserts);
    }

    /** 已发生的单表查询记录（按调用顺序）。 */
    public synchronized List<SelectCall> selectCalls() {
        return List.copyOf(selects);
    }

    /** 已发生的单表计数记录（按调用顺序）。 */
    public synchronized List<CountCall> countCalls() {
        return List.copyOf(counts);
    }

    /** 清空调用记录（保留数据），便于每段断言只看本次请求发出的 SQL。 */
    public synchronized void resetCalls() {
        inserts.clear();
        selects.clear();
        counts.clear();
    }

    /** 行的只读快照（跨月查找，测试断言用）。 */
    public FavoriteEntity find(String favoriteId) {
        return tables.values().stream()
                .flatMap(List::stream)
                .filter(row -> favoriteId.equals(row.getFavoriteId()))
                .findFirst()
                .map(FakeFavoriteMapper::copy)
                .orElse(null);
    }

    @Override
    public int insert(String favoriteId, long accountId, String targetType, String targetId,
                      String name, Instant createdAt) {
        synchronized (this) {
            inserts.add(new InsertCall(favoriteId, accountId, targetType, targetId, name, createdAt));
        }
        List<FavoriteEntity> table = table(createdAt);
        boolean duplicate = table.stream().anyMatch(row -> row.getAccountId() == accountId
                && eq(row.getTargetType(), targetType) && eq(row.getTargetId(), targetId));
        if (duplicate) {
            return 0;
        }
        FavoriteEntity row = new FavoriteEntity();
        row.setFavoriteId(favoriteId);
        row.setAccountId(accountId);
        row.setTargetType(targetType);
        row.setTargetId(targetId);
        row.setName(name);
        row.setCreatedAt(createdAt);
        table.add(row);
        return 1;
    }

    @Override
    public FavoriteEntity selectByAccountAndTarget(long accountId, String targetType,
                                                   String targetId, Instant createdAt) {
        synchronized (this) {
            selects.add(new SelectCall("selectByAccountAndTarget", accountId, targetType, targetId,
                    createdAt, 0, 0));
        }
        return table(createdAt).stream()
                .filter(row -> row.getAccountId() == accountId
                        && eq(row.getTargetType(), targetType) && eq(row.getTargetId(), targetId))
                .findFirst()
                .map(FakeFavoriteMapper::copy)
                .orElse(null);
    }

    @Override
    public List<FavoriteEntity> selectByAccount(long accountId, Instant createdAt, int limit, int offset) {
        synchronized (this) {
            selects.add(new SelectCall("selectByAccount", accountId, null, null, createdAt, limit, offset));
        }
        return page(table(createdAt).stream()
                .filter(row -> row.getAccountId() == accountId)
                .sorted(newestFirst())
                .toList(), limit, offset);
    }

    @Override
    public long countByAccount(long accountId, Instant createdAt) {
        synchronized (this) {
            counts.add(new CountCall("countByAccount", accountId, null, createdAt));
        }
        return table(createdAt).stream().filter(row -> row.getAccountId() == accountId).count();
    }

    @Override
    public List<FavoriteEntity> selectByAccountAndType(long accountId, String targetType,
                                                       Instant createdAt, int limit, int offset) {
        synchronized (this) {
            selects.add(new SelectCall("selectByAccountAndType", accountId, targetType, null,
                    createdAt, limit, offset));
        }
        return page(table(createdAt).stream()
                .filter(row -> row.getAccountId() == accountId
                        && eq(row.getTargetType(), targetType))
                .sorted(newestFirst())
                .toList(), limit, offset);
    }

    @Override
    public long countByAccountAndType(long accountId, String targetType, Instant createdAt) {
        synchronized (this) {
            counts.add(new CountCall("countByAccountAndType", accountId, targetType, createdAt));
        }
        return table(createdAt).stream()
                .filter(row -> row.getAccountId() == accountId
                        && eq(row.getTargetType(), targetType))
                .count();
    }

    private List<FavoriteEntity> table(Instant createdAt) {
        return tables.computeIfAbsent(monthOf(createdAt), key -> new ArrayList<>());
    }

    private static String monthOf(Instant createdAt) {
        return YearMonth.from(createdAt.atZone(ZoneOffset.UTC)).format(MONTH);
    }

    private static Comparator<FavoriteEntity> newestFirst() {
        return Comparator
                .comparing(FavoriteEntity::getCreatedAt,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(FavoriteEntity::getFavoriteId,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .reversed();
    }

    private static List<FavoriteEntity> page(List<FavoriteEntity> rows, int limit, int offset) {
        int from = Math.min(Math.max(offset, 0), rows.size());
        int to = Math.min(from + Math.max(limit, 0), rows.size());
        return rows.subList(from, to).stream().map(FakeFavoriteMapper::copy).toList();
    }

    private static boolean eq(String left, String right) {
        return left == null ? right == null : left.equals(right);
    }

    private static FavoriteEntity copy(FavoriteEntity source) {
        FavoriteEntity copy = new FavoriteEntity();
        copy.setFavoriteId(source.getFavoriteId());
        copy.setAccountId(source.getAccountId());
        copy.setTargetType(source.getTargetType());
        copy.setTargetId(source.getTargetId());
        copy.setName(source.getName());
        copy.setCreatedAt(source.getCreatedAt());
        return copy;
    }

    /** 一次 {@code insert} 的入参快照。 */
    public record InsertCall(String favoriteId, long accountId, String targetType, String targetId,
                             String name, Instant createdAt) {
    }

    /** 一次单表查询的入参快照（{@code createdAt} 即分表路由依据）。 */
    public record SelectCall(String method, long accountId, String targetType, String targetId,
                             Instant createdAt, int limit, int offset) {

        /** UTC 月份 {@code yyyyMM}（断言实际读的月表）。 */
        public String month() {
            return monthOf(createdAt);
        }
    }

    /** 一次单表计数的入参快照。 */
    public record CountCall(String method, long accountId, String targetType, Instant createdAt) {

        /** UTC 月份 {@code yyyyMM}。 */
        public String month() {
            return monthOf(createdAt);
        }
    }
}