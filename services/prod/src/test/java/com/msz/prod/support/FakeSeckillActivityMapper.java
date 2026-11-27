package com.msz.prod.support;

import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.repository.SeckillActivityMapper;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * {@link SeckillActivityMapper} 的测试假件（不连数据库）：内存活动表 + 与注解 SQL 同语义的
 * 「按状态 / 多状态 / 校准扫描」读与「条件回写」写。
 *
 * <p><b>排序口径与注解 SQL 逐条对齐</b>：{@link #selectByStatus} 按 {@code start_at ASC, activity_id ASC}；
 * {@link #selectByStatuses} 先按状态序 {@code ONGOING → UPCOMING → ENDED}，再按 {@code start_at ASC}；
 * {@link #selectStatusDrifted} 只返回「三段时间窗与库内状态不一致」的行。</p>
 *
 * <p>{@link #updateStatus} 复刻真实 SQL 的条件更新语义：{@code status = expected} 不成立返回 {@code 0}
 * 且不改内存行；成功才改状态并记一条回写日志（断言校准任务用的是同一派生函数）。</p>
 */
public final class FakeSeckillActivityMapper implements SeckillActivityMapper {

    private final Map<String, SeckillActivityEntity> rows = new LinkedHashMap<>();

    private final List<String> statusUpdates = new ArrayList<>();

    private int statusDriftScans;

    /** 追加一行活动（状态、时间按契约字符串形态入参，便于测试构造）。 */
    public FakeSeckillActivityMapper add(String activityId, String itemId, String seckillPrice,
                                         int purchaseLimit, String status, String startAtIso, String endAtIso) {
        SeckillActivityEntity row = new SeckillActivityEntity();
        row.setActivityId(activityId);
        row.setItemId(itemId);
        row.setSeckillPrice(seckillPrice == null ? null : new BigDecimal(seckillPrice));
        row.setPurchaseLimit(purchaseLimit);
        row.setStatus(status);
        row.setStartAt(Instant.parse(startAtIso));
        row.setEndAt(Instant.parse(endAtIso));
        row.setCreatedAt(row.getStartAt());
        row.setUpdatedAt(row.getStartAt());
        rows.put(activityId, row);
        return this;
    }

    /** 按主键取当前行（只读快照）。 */
    public SeckillActivityEntity row(String activityId) {
        SeckillActivityEntity row = rows.get(activityId);
        return row == null ? null : copy(row);
    }

    /** 回写日志（{@code actId:expected->target}，按调用顺序）。 */
    public List<String> statusUpdates() {
        return List.copyOf(statusUpdates);
    }

    /** 校准扫描次数。 */
    public int statusDriftScans() {
        return statusDriftScans;
    }

    @Override
    public int insert(SeckillActivityEntity activity) {
        if (rows.containsKey(activity.getActivityId())) {
            return 0;
        }
        rows.put(activity.getActivityId(), copy(activity));
        return 1;
    }

    @Override
    public SeckillActivityEntity selectById(String activityId) {
        SeckillActivityEntity row = rows.get(activityId);
        return row == null ? null : copy(row);
    }

    @Override
    public List<SeckillActivityEntity> selectByStatus(String status, int limit, int offset) {
        List<SeckillActivityEntity> matched = rows.values().stream()
                .filter(row -> status.equals(row.getStatus()))
                .sorted(Comparator.comparing(SeckillActivityEntity::getStartAt,
                                Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(SeckillActivityEntity::getActivityId))
                .toList();
        return slice(matched, limit, offset);
    }

    @Override
    public List<SeckillActivityEntity> selectByItem(String itemId, int limit, int offset) {
        List<SeckillActivityEntity> matched = rows.values().stream()
                .filter(row -> itemId.equals(row.getItemId()))
                .sorted(Comparator.comparing(SeckillActivityEntity::getCreatedAt,
                                Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(SeckillActivityEntity::getActivityId)
                        .reversed())
                .toList();
        return slice(matched, limit, offset);
    }

    @Override
    public int updateStatus(String activityId, String expectedStatus, String targetStatus, Instant updatedAt) {
        SeckillActivityEntity row = rows.get(activityId);
        if (row == null || !expectedStatus.equals(row.getStatus())) {
            return 0;
        }
        row.setStatus(targetStatus);
        row.setUpdatedAt(updatedAt);
        statusUpdates.add(activityId + ":" + expectedStatus + "->" + targetStatus);
        return 1;
    }

    @Override
    public long countByStatus(String status) {
        return rows.values().stream().filter(row -> status.equals(row.getStatus())).count();
    }

    @Override
    public List<SeckillActivityEntity> selectByStatuses(List<String> statuses, int limit, int offset) {
        List<SeckillActivityEntity> matched = rows.values().stream()
                .filter(row -> statuses.contains(row.getStatus()))
                .sorted(Comparator.comparingInt((SeckillActivityEntity row) -> statusRank(row.getStatus()))
                        .thenComparing(SeckillActivityEntity::getStartAt,
                                Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(SeckillActivityEntity::getActivityId))
                .toList();
        return slice(matched, limit, offset);
    }

    @Override
    public long countByStatuses(List<String> statuses) {
        return rows.values().stream().filter(row -> statuses.contains(row.getStatus())).count();
    }

    @Override
    public List<SeckillActivityEntity> selectStatusDrifted(Instant now, int limit) {
        statusDriftScans++;
        List<SeckillActivityEntity> drifted = rows.values().stream()
                .filter(row -> !derived(row, now).equals(row.getStatus()))
                .sorted(Comparator.comparing(SeckillActivityEntity::getUpdatedAt,
                                Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(SeckillActivityEntity::getActivityId))
                .limit(limit)
                .toList();
        return drifted.stream().map(FakeSeckillActivityMapper::copy).toList();
    }

    /** 与生产同一个派生口径的镜像（只用于假件内筛选，断言仍以生产类为准）。 */
    private static String derived(SeckillActivityEntity row, Instant now) {
        if (row.getStartAt() == null || now.isBefore(row.getStartAt())) {
            return "UPCOMING";
        }
        if (row.getEndAt() == null || !now.isBefore(row.getEndAt())) {
            return "ENDED";
        }
        return "ONGOING";
    }

    private static int statusRank(String status) {
        return switch (status == null ? "" : status.toUpperCase(Locale.ROOT)) {
            case "ONGOING" -> 0;
            case "UPCOMING" -> 1;
            default -> 2;
        };
    }

    private static List<SeckillActivityEntity> slice(List<SeckillActivityEntity> rows, int limit, int offset) {
        if (offset >= rows.size() || limit <= 0) {
            return List.of();
        }
        int end = Math.min(offset + limit, rows.size());
        return rows.subList(offset, end).stream().map(FakeSeckillActivityMapper::copy).toList();
    }

    private static SeckillActivityEntity copy(SeckillActivityEntity row) {
        SeckillActivityEntity copy = new SeckillActivityEntity();
        copy.setActivityId(row.getActivityId());
        copy.setItemId(row.getItemId());
        copy.setSeckillPrice(row.getSeckillPrice());
        copy.setPurchaseLimit(row.getPurchaseLimit());
        copy.setStatus(row.getStatus());
        copy.setStartAt(row.getStartAt());
        copy.setEndAt(row.getEndAt());
        copy.setCreatedAt(row.getCreatedAt());
        copy.setUpdatedAt(row.getUpdatedAt());
        return copy;
    }
}