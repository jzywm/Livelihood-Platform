package com.msz.trade.repository;

import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.trade.pojo.entity.WriteIdempotencyEntity;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * {@link IdempotencyStore} 的 TRADE 数据库实现（任务 4.1 / 4.2 / design D6 / Ruling G12）。
 *
 * <p><b>正确性不依赖 Redis</b>：本机与 CI 都没有 Redis。{@code trade_write_idempotency} 是幂等记录的
 * 唯一事实源：抢占 = {@code INSERT IGNORE}，回填 = 条件 {@code UPDATE}，回放 = 按主键读结果快照。
 * Redis 若可用也只能做前置缓存，不参与本类的判定。</p>
 *
 * <p><b>四类操作与表语义</b>（详见 {@link WriteIdempotencyMapper}）：</p>
 * <ul>
 *   <li>{@link #claim}：{@code INSERT IGNORE} 成功即首次；主键冲突即重放/并发。
 *       若冲突行是<b>已过期</b>的 {@code IN_PROGRESS}（进程崩溃遗留），删除后重试一次——
 *       过期时间取 {@code created_at + ttl}（缺省 24h），不会误抢仍在执行中的请求；</li>
 *   <li>{@link #complete}：仅当仍为 {@code IN_PROGRESS} 时写 {@code DONE + result_snapshot}；</li>
 *   <li>{@link #find}：{@code IN_PROGRESS} → 占位态（payload 为空），{@code DONE} → 首次结果；</li>
 *   <li>{@link #release}：删除该行（首次执行抛异常时调用，同键可重试）。</li>
 * </ul>
 *
 * <p><b>事务边界</b>：每次操作一个 {@link SqlSession} 并提交；业务动作（订单/托管/事件/评价）在自己的
 * 会话里提交。若业务已提交而 {@code complete} 失败（极端窗口），该键会停在 {@code IN_PROGRESS}，
 * 后续重放回 {@code 409 + 3008}（fail-closed，不重复执行）——这是有意的取舍，已在实现报告登记。</p>
 *
 * <p><b>为什么不是 final</b>：与 {@code OrderDao} 一致，测试替身可继承覆盖（不 openSession）。</p>
 */
public class JdbcWriteIdempotencyStore implements IdempotencyStore {

    /** 占位态（已抢占、首次结果尚未回填）。 */
    public static final String STATE_IN_PROGRESS = "IN_PROGRESS";

    /** 完成态（首次结果已回填，可回放）。 */
    public static final String STATE_DONE = "DONE";

    private static final Logger log = LoggerFactory.getLogger(JdbcWriteIdempotencyStore.class);

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory TRADE 共用的 MyBatis 工厂（{@code trade_write_idempotency} 不分片）
     */
    public JdbcWriteIdempotencyStore(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    @Override
    public boolean claim(IdempotencyRecord record, long ttlSeconds) {
        Objects.requireNonNull(record, "record");
        WriteIdempotencyEntity entity = toEntity(record, ttlSeconds);
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(WriteIdempotencyMapper.class).insertIgnore(entity);
            session.commit();
            if (rows == 1) {
                return true;
            }
            WriteIdempotencyEntity existing = session.getMapper(WriteIdempotencyMapper.class)
                    .selectByKey(record.idempotencyKey());
            if (existing != null && STATE_IN_PROGRESS.equals(existing.getState())
                    && isExpired(existing)) {
                // 崩溃遗留的占位行：过期后允许接管（过期窗默认 24h，不会误抢执行中的请求）
                log.warn("幂等占位记录已过期，删除后重新抢占 key={} created={} expires={}",
                        record.idempotencyKey(), existing.getCreatedAt(), existing.getExpiresAt());
                session.getMapper(WriteIdempotencyMapper.class).deleteByKey(record.idempotencyKey());
                session.commit();
                return session.getMapper(WriteIdempotencyMapper.class).insertIgnore(entity) == 1;
            }
            return false;
        }
    }

    @Override
    public void complete(IdempotencyRecord record, long ttlSeconds) {
        Objects.requireNonNull(record, "record");
        String payload = record.responsePayload();
        if (payload == null || payload.isEmpty()) {
            log.warn("幂等结果为空，跳过回填（调用方应保证首次结果非空）key={}", record.idempotencyKey());
            return;
        }
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(WriteIdempotencyMapper.class)
                    .markDone(record.idempotencyKey(), payload);
            session.commit();
            if (rows == 0) {
                log.warn("幂等结果回填影响 0 行（记录已删除或被并发回填）key={}", record.idempotencyKey());
            }
        }
    }

    @Override
    public IdempotencyRecord find(String idempotencyKey) {
        try (SqlSession session = sessionFactory.openSession()) {
            WriteIdempotencyEntity entity = session.getMapper(WriteIdempotencyMapper.class)
                    .selectByKey(idempotencyKey);
            if (entity == null) {
                return null;
            }
            boolean pending = STATE_IN_PROGRESS.equals(entity.getState());
            return new IdempotencyRecord(
                    entity.getIdemKey(),
                    entity.getOperation(),
                    ErrorCode.OK,
                    pending || entity.getResultSnapshot() == null ? "" : entity.getResultSnapshot(),
                    toInstant(entity.getCreatedAt()));
        }
    }

    @Override
    public void release(String idempotencyKey) {
        try (SqlSession session = sessionFactory.openSession()) {
            session.getMapper(WriteIdempotencyMapper.class).deleteByKey(idempotencyKey);
            session.commit();
        }
    }

    /** {@link IdempotencyRecord} → 行（{@code IN_PROGRESS} + 空结果）。 */
    private static WriteIdempotencyEntity toEntity(IdempotencyRecord record, long ttlSeconds) {
        if (ttlSeconds <= 0) {
            throw new IllegalArgumentException("ttlSeconds must be positive: " + ttlSeconds);
        }
        Instant claimedAt = record.createdAt() == null
                ? utcNow()
                : record.createdAt().truncatedTo(ChronoUnit.MILLIS);
        WriteIdempotencyEntity entity = new WriteIdempotencyEntity();
        entity.setIdemKey(record.idempotencyKey());
        // 场景名即操作名（cancel / accept / review）；order_id 从键前缀解析会耦合格式，改用下面 set
        entity.setOperation(record.bizScene());
        entity.setState(STATE_IN_PROGRESS);
        entity.setResultSnapshot(null);
        entity.setCreatedAt(LocalDateTime.ofInstant(claimedAt, ZoneOffset.UTC));
        entity.setExpiresAt(LocalDateTime.ofInstant(claimedAt.plusSeconds(ttlSeconds), ZoneOffset.UTC));
        entity.setOrderId(orderIdOf(record.idempotencyKey()));
        return entity;
    }

    /** 从作用域键 {@code orderId:operation:key} 解析订单号（解析失败记 0，仅用于排障索引）。 */
    private static long orderIdOf(String scopedKey) {
        if (scopedKey == null) {
            return 0L;
        }
        int separator = scopedKey.indexOf(':');
        if (separator <= 0) {
            return 0L;
        }
        try {
            return Long.parseLong(scopedKey.substring(0, separator));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static boolean isExpired(WriteIdempotencyEntity entity) {
        return entity.getExpiresAt() != null && entity.getExpiresAt().isBefore(utcNowLocal());
    }

    private static Instant toInstant(LocalDateTime value) {
        return value == null ? utcNow() : value.toInstant(ZoneOffset.UTC);
    }

    private static Instant utcNow() {
        return Instant.now().truncatedTo(ChronoUnit.MILLIS);
    }

    private static LocalDateTime utcNowLocal() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }
}