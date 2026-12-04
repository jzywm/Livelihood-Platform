package com.msz.prod.application.recommend;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.pojo.bo.RecommendSnapshot;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

/**
 * 推荐快照的唯一读写落点（design D8）：键口径、TTL、序列化与「写一次不可覆盖」都在本类。
 *
 * <p><b>键口径</b>：{@code prod:recommend:snapshot:{yyyyMMdd}}，{@code yyyyMMdd} 取
 * {@code Asia/Shanghai} 的<b>生成日</b>（由 {@link RecommendClock} 给出）。版本号可由时钟推出，
 * 所以不需要「当前版本指针」键——不覆盖写、不跨日混批。</p>
 *
 * <p><b>为什么只用 {@code setNx} / {@code get}</b>：{@code _common} 的 {@link StringRedisOps}
 * 现有原语是 {@code incr/expire/get/getDel/setNx/eval} 六个，外加覆盖写
 * {@code set(key, value, ttlSeconds)}（design D10）。快照语义恰好是「同一天只写一次」，与
 * {@code setNx(json, ttl)} 天然吻合——即便已有覆盖写，本类也不用 {@code set}；失败时
 * <b>不删旧键、不改 TTL</b>（design D8「生成失败保留上一版」），因此本类不提供删除/覆盖方法。</p>
 *
 * <p>读侧对脏数据（非 JSON、缺字段）只记 WARN 并返回 {@code null}，让调用方回退上一版或现场生成，
 * 不把「Redis 里那份坏了」放大成整页 500。</p>
 */
@Component
public class RecommendSnapshotStore {

    private static final Logger log = LoggerFactory.getLogger(RecommendSnapshotStore.class);

    /** 快照键前缀（er.md 已登记的 {@code prod:recommend:snapshot:*} 同族）。 */
    public static final String KEY_PREFIX = "prod:recommend:snapshot:";

    /** 快照 TTL：2 天（今日 + 昨日回退都要可读，design D8）。 */
    public static final long TTL_SECONDS = 2L * 24L * 60L * 60L;

    /** 版本号格式 {@code yyyyMMdd}（BASIC_ISO_DATE 正好是 yyyyMMdd，无分隔符）。 */
    private static final DateTimeFormatter VERSION_FORMAT = DateTimeFormatter.BASIC_ISO_DATE;

    private final StringRedisOps redis;

    private final ObjectMapper json;

    /**
     * @param redis Redis 原语抽象（六原语 + {@code set}，design D10；懒加载：
     *              {@code LettuceStringRedisOps} 构造即建连）
     * @param json  快照 JSON 编解码器（容器提供的 {@code ObjectMapper}）
     */
    public RecommendSnapshotStore(@Lazy StringRedisOps redis, ObjectMapper json) {
        this.redis = redis;
        this.json = json;
    }

    /** 生成日 → 快照版本号（{@code yyyyMMdd}）。 */
    public static String versionOf(LocalDate day) {
        return day == null ? "" : day.format(VERSION_FORMAT);
    }

    /** 版本号 → 快照键。 */
    public static String keyOf(String version) {
        return KEY_PREFIX + (version == null ? "" : version.trim());
    }

    /**
     * 读一个版本的快照。
     *
     * @param version 版本号（{@code yyyyMMdd}）
     * @return 快照；键不存在 / 空值 / 无法解析时返回 {@code null}（不抛异常、不返回半成品）
     */
    public RecommendSnapshot read(String version) {
        String raw = redis.get(keyOf(version));
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            RecommendSnapshot snapshot = json.readValue(raw, RecommendSnapshot.class);
            if (snapshot == null) {
                return null;
            }
            if (!version.equals(snapshot.version())) {
                // 键与内容版本不一致 = 那份数据不属于这个版本，不能拿来凑页面（否则跨日混批）
                log.warn("推荐快照版本与键不一致，按「该版本不存在」处理：key={} 内容版本={}",
                        keyOf(version), snapshot.version());
                return null;
            }
            return snapshot;
        } catch (JsonProcessingException e) {
            log.warn("推荐快照无法解析，按「该版本不存在」处理（不阻断读路径）key={} reason={}",
                    keyOf(version), e.getOriginalMessage());
            return null;
        }
    }

    /**
     * 写一次快照（{@code SET NX + EX}）：同版本已存在时<b>不覆盖</b>，返回 {@code false}。
     *
     * @param snapshot 待写快照（版本号取 {@link RecommendSnapshot#version()}）
     * @return {@code true} 表示本次写入；{@code false} 表示同版本已存在（并发/重复触发），调用方应改读
     */
    public boolean writeIfAbsent(RecommendSnapshot snapshot) {
        if (snapshot == null || snapshot.version().isEmpty()) {
            throw new IllegalArgumentException("推荐快照缺少版本号，拒绝写入（版本号是隔离自然日的唯一依据）");
        }
        String body;
        try {
            body = json.writeValueAsString(snapshot);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("推荐快照序列化失败：version=" + snapshot.version(), e);
        }
        Boolean written = redis.setNx(keyOf(snapshot.version()), body, TTL_SECONDS);
        return Boolean.TRUE.equals(written);
    }
}