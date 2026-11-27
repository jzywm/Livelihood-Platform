package com.msz.prod.support;

import com.msz.prod.pojo.entity.SeckillSkuEntity;
import com.msz.prod.repository.SeckillSkuMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * {@link SeckillSkuMapper} 的测试假件（不连数据库）：内存活动账本 +
 * 与注解 SQL 同语义的求和/点查/乐观锁扣减与回补。
 *
 * <p><b>乐观锁语义逐字复刻</b>：{@code deduct} 只在 {@code version} 相等且
 * {@code sold + quantity <= stock} 时把 {@code sold += quantity}、{@code version += 1} 并返回 {@code 1}；
 * 否则返回 {@code 0} 且不改行。{@link #failNextDeducts(int)} 可让接下来 N 次扣减按「版本冲突」失败，
 * 用来断言用例「有限次重读重算」与「重试耗尽后回补 Redis + 3007」。</p>
 */
public final class FakeSeckillSkuMapper implements SeckillSkuMapper {

    private final Map<Long, SeckillSkuEntity> rows = new LinkedHashMap<>();

    private final List<String> deductCalls = new ArrayList<>();

    private int failuresRemaining;

    /** 追加一行活动库存（{@code spec} 无规格传空串）。 */
    public FakeSeckillSkuMapper add(long seckillSkuId, String activityId, String spec, int stock, int sold) {
        SeckillSkuEntity row = new SeckillSkuEntity();
        row.setSeckillSkuId(seckillSkuId);
        row.setActivityId(activityId);
        row.setSpec(spec == null ? "" : spec);
        row.setStock(stock);
        row.setSold(sold);
        row.setVersion(0L);
        row.setCreatedAt(Instant.parse("2026-11-01T00:00:00Z"));
        row.setUpdatedAt(row.getCreatedAt());
        rows.put(seckillSkuId, row);
        return this;
    }

    /** 让接下来 {@code count} 次扣减按版本冲突失败（{@code 0} 行，不改内存）。 */
    public FakeSeckillSkuMapper failNextDeducts(int count) {
        this.failuresRemaining = count;
        return this;
    }

    /**
     * 直接把某行的 {@code sold} 推进若干件（不经版本校验）。
     *
     * <p>用于模拟「Redis 闸门已放行、但库层已被另一实例抢空」的真实竞态：
     * 用例在闸门替身的 {@code acquire} 里调用它，从而让 DB 对账读到不足的余量。</p>
     */
    public FakeSeckillSkuMapper spend(long seckillSkuId, int quantity) {
        SeckillSkuEntity row = rows.get(seckillSkuId);
        if (row != null) {
            row.setSold(row.getSold() + quantity);
        }
        return this;
    }

    /** 移除某行（模拟对账前该行已被并发删除，{@code selectById} 返回 {@code null}）。 */
    public FakeSeckillSkuMapper remove(long seckillSkuId) {
        rows.remove(seckillSkuId);
        return this;
    }

    /** 扣减调用记录（{@code skuId:quantity:version}，按调用顺序）。 */
    public List<String> deductCalls() {
        return List.copyOf(deductCalls);
    }

    /** 当前行快照。 */
    public SeckillSkuEntity row(long seckillSkuId) {
        SeckillSkuEntity row = rows.get(seckillSkuId);
        return row == null ? null : copy(row);
    }

    @Override
    public int insert(SeckillSkuEntity seckillSku) {
        if (rows.containsKey(seckillSku.getSeckillSkuId())) {
            return 0;
        }
        rows.put(seckillSku.getSeckillSkuId(), copy(seckillSku));
        return 1;
    }

    @Override
    public SeckillSkuEntity selectById(long seckillSkuId) {
        SeckillSkuEntity row = rows.get(seckillSkuId);
        return row == null ? null : copy(row);
    }

    @Override
    public SeckillSkuEntity selectByActivityAndSpec(String activityId, String spec) {
        return rows.values().stream()
                .filter(row -> activityId.equals(row.getActivityId()) && spec.equals(row.getSpec()))
                .findFirst()
                .map(FakeSeckillSkuMapper::copy)
                .orElse(null);
    }

    @Override
    public List<SeckillSkuEntity> selectByActivity(String activityId) {
        return rows.values().stream()
                .filter(row -> activityId.equals(row.getActivityId()))
                .sorted(Comparator.comparing(SeckillSkuEntity::getSpec))
                .map(FakeSeckillSkuMapper::copy)
                .toList();
    }

    @Override
    public List<SeckillSkuEntity> selectByActivities(List<String> activityIds) {
        return rows.values().stream()
                .filter(row -> activityIds.contains(row.getActivityId()))
                .sorted(Comparator.comparing(SeckillSkuEntity::getActivityId)
                        .thenComparing(SeckillSkuEntity::getSpec))
                .map(FakeSeckillSkuMapper::copy)
                .toList();
    }

    @Override
    public long sumStock(String activityId) {
        return rows.values().stream()
                .filter(row -> activityId.equals(row.getActivityId()))
                .mapToLong(SeckillSkuEntity::getStock)
                .sum();
    }

    @Override
    public long sumRemaining(String activityId) {
        return rows.values().stream()
                .filter(row -> activityId.equals(row.getActivityId()))
                .mapToLong(row -> (long) row.getStock() - row.getSold())
                .sum();
    }

    @Override
    public int deduct(long seckillSkuId, int quantity, long version, Instant updatedAt) {
        SeckillSkuEntity row = rows.get(seckillSkuId);
        deductCalls.add(seckillSkuId + ":" + quantity + ":" + version);
        if (row == null) {
            return 0;
        }
        if (failuresRemaining > 0) {
            failuresRemaining--;
            return 0;
        }
        if (row.getVersion() != version || (long) row.getSold() + quantity > row.getStock()) {
            return 0;
        }
        row.setSold(row.getSold() + quantity);
        row.setVersion(row.getVersion() + 1);
        row.setUpdatedAt(updatedAt);
        return 1;
    }

    @Override
    public int restore(long seckillSkuId, int quantity, long version, Instant updatedAt) {
        SeckillSkuEntity row = rows.get(seckillSkuId);
        if (row == null) {
            return 0;
        }
        if (row.getVersion() != version || row.getSold() < quantity) {
            return 0;
        }
        row.setSold(row.getSold() - quantity);
        row.setVersion(row.getVersion() + 1);
        row.setUpdatedAt(updatedAt);
        return 1;
    }

    private static SeckillSkuEntity copy(SeckillSkuEntity row) {
        SeckillSkuEntity copy = new SeckillSkuEntity();
        copy.setSeckillSkuId(row.getSeckillSkuId());
        copy.setActivityId(row.getActivityId());
        copy.setSpec(row.getSpec());
        copy.setStock(row.getStock());
        copy.setSold(row.getSold());
        copy.setVersion(row.getVersion());
        copy.setCreatedAt(row.getCreatedAt());
        copy.setUpdatedAt(row.getUpdatedAt());
        return copy;
    }
}