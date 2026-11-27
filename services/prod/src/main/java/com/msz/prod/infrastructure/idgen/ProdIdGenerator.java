package com.msz.prod.infrastructure.idgen;

import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenAlert;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.JdbcSegmentSource;
import com.msz.common.idgen.SnowflakeIdGenerator;
import com.msz.common.idgen.WorkerIdRegistry;
import com.msz.common.redis.StringRedisOps;
import java.time.Duration;
import java.util.Objects;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;

/**
 * PROD 发号器（design D11）：四类号共用一个雪花/号段号源，**前缀在应用层拼**。
 *
 * <p><b>号源</b>：{@link SnowflakeIdGenerator}（{@code workerId} 由 {@link WorkerIdRegistry} 向 Redis
 * 领取并持租约；时钟回拨超预算时切 {@link JdbcSegmentSource} 号段轨，表 {@code id_allocator}、
 * 步长 1000，DDL 见 {@code services/_common/src/main/resources/db/id_allocator.sql}）。
 * 本类只负责「按业务标签取号 + 拼前缀 + 续租」，不改公共层的发号公式与回拨三档。</p>
 *
 * <table border="1">
 *   <caption>er.md §5.4 主键策略 → 本类方法</caption>
 *   <tr><th>列</th><th>存储</th><th>API/契约输出</th><th>方法</th><th>bizTag</th></tr>
 *   <tr><td>{@code item.item_id}</td><td>雪花 {@code long}</td><td>{@code item_} 前缀串</td>
 *       <td>{@link #nextItemId()} / {@link #nextItemIdText()}</td><td>{@code item}</td></tr>
 *   <tr><td>{@code favorite.favorite_id}</td><td>{@code varchar(32)}（带前缀）</td><td>原样</td>
 *       <td>{@link #nextFavoriteId()}</td><td>{@code favorite}</td></tr>
 *   <tr><td>{@code inquiry.inquiry_id}</td><td>{@code varchar(32)}（带前缀）</td><td>原样</td>
 *       <td>{@link #nextInquiryId()}</td><td>{@code inquiry}</td></tr>
 *   <tr><td>{@code seckillVoucher}</td><td>Redis 键（不入库）</td><td>{@code skv_} 前缀串</td>
 *       <td>{@link #nextSeckillVoucher()}</td><td>{@code seckill}</td></tr>
 * </table>
 *
 * <p><b>为什么前缀不落库</b>：{@code er.md} 的 {@code favorite_id}/{@code inquiry_id} 是
 * {@code varchar(32)} 业务号，而 {@code _common} 的 {@link IdGenerator} 只产 {@code long}，
 * 前缀只能由应用层拼；{@code item_id} 存 {@code bigint}（避免字符串主键的索引代价），
 * 前缀只在 API 输出时拼。</p>
 *
 * <p><b>workerId 租约</b>：{@link #bootstrap} 启动即 {@code acquire}（撞车由公共层拒绝发号 + P0），
 * 之后按 {@code renewInterval}（缺省 30s，租约 60s）定时 {@code renew}；续租失败只告警不中断发号
 * （租约到期前下一次续租仍可成功，发号本身不依赖 Redis 读写）。</p>
 */
public final class ProdIdGenerator implements IdGenerator, AutoCloseable {

    /** 商品主键的号段标签（与表名同源，L2 回拨切号段时按 tag 分账）。 */
    public static final String ITEM_BIZ_TAG = "item";
    /** 收藏号的号段标签。 */
    public static final String FAVORITE_BIZ_TAG = "favorite";
    /** 询价单号的号段标签。 */
    public static final String INQUIRY_BIZ_TAG = "inquiry";
    /** 秒杀凭证的号段标签。 */
    public static final String SECKILL_BIZ_TAG = "seckill";

    /** 商品号 API 前缀（DB 不存前缀）。 */
    public static final String ITEM_PREFIX = "item_";
    /** 收藏号前缀。 */
    public static final String FAVORITE_PREFIX = "fav_";
    /** 询价单号前缀。 */
    public static final String INQUIRY_PREFIX = "inq_";
    /** 秒杀凭证前缀。 */
    public static final String VOUCHER_PREFIX = "skv_";

    /** workerId 租约续租间隔：租约 60s，续租 30s（er.md §5.4 / design D11）。 */
    public static final Duration DEFAULT_RENEW_INTERVAL = Duration.ofSeconds(30);

    private final IdGenerator delegate;
    private final WorkerIdRegistry workerIdRegistry;
    private final ScheduledExecutorService renewer;

    /**
     * 只包号源的构造（无 workerId 租约）：供单测与「已由外部完成租约」的装配使用。
     *
     * @param delegate 雪花/号段号源
     */
    public ProdIdGenerator(IdGenerator delegate) {
        this(delegate, null, null);
    }

    private ProdIdGenerator(IdGenerator delegate, WorkerIdRegistry workerIdRegistry,
                            ScheduledExecutorService renewer) {
        this.delegate = Objects.requireNonNull(delegate, "delegate");
        this.workerIdRegistry = workerIdRegistry;
        this.renewer = renewer;
    }

    /**
     * 装配入口：领 workerId → 建雪花/号段号源（{@link JdbcSegmentSource} 兜底）→ 启动定时续租。
     *
     * <p>Redis 领取失败或 workerId 撞车时由公共层抛 {@code IdGenException}（拒绝发号 + P0），
     * 本类不吞异常——「领不到 workerId 仍然发号」会产出重复主键。</p>
     *
     * @param dataSource     号段轨的数据源（{@code id_allocator} 表，L2 回拨时才真正访问）
     * @param redisOps       workerId 租约用的 Redis 原语
     * @param alert          发号告警钩子（P0/P1/P2）
     * @param instanceId     实例标识（同一实例重复 acquire 只续租）
     * @param renewInterval  续租间隔（必须为正；传 {@code null} 用缺省 30s）
     * @return 已领取租约并启动续租的发号器
     */
    public static ProdIdGenerator bootstrap(DataSource dataSource, StringRedisOps redisOps,
                                            IdGenAlert alert, String instanceId,
                                            Duration renewInterval) {
        Objects.requireNonNull(dataSource, "dataSource");
        Objects.requireNonNull(redisOps, "redisOps");
        Objects.requireNonNull(alert, "alert");
        Objects.requireNonNull(instanceId, "instanceId");
        Duration interval = renewInterval == null ? DEFAULT_RENEW_INTERVAL : renewInterval;
        if (interval.isNegative() || interval.isZero()) {
            throw new IllegalArgumentException("续租间隔必须为正: " + interval);
        }

        WorkerIdRegistry registry = new WorkerIdRegistry(redisOps, alert);
        long workerId = registry.acquire(instanceId);
        IdGenerator generator = new SnowflakeIdGenerator(
                workerId,
                System::currentTimeMillis,
                new JdbcSegmentSource(dataSource, instanceId),
                alert,
                new DefaultIdGenMetrics(),
                new SnowflakeIdGenerator.Config());

        ScheduledExecutorService renewer = Executors.newSingleThreadScheduledExecutor(runnable -> {
            Thread thread = new Thread(runnable, "prod-idgen-renewer");
            thread.setDaemon(true);
            return thread;
        });
        long periodMillis = interval.toMillis();
        renewer.scheduleAtFixedRate(() -> {
            try {
                registry.renew();
            } catch (RuntimeException e) {
                alert.alert(1, "workerId 续租失败（租约 60s，下一次续租仍可恢复）：" + e.getMessage());
            }
        }, periodMillis, periodMillis, TimeUnit.MILLISECONDS);

        return new ProdIdGenerator(generator, registry, renewer);
    }

    /** 商品主键（雪花 {@code long}，存库值；API 输出见 {@link #nextItemIdText()}）。 */
    public long nextItemId() {
        return delegate.nextId(ITEM_BIZ_TAG);
    }

    /** 商品号的 API 输出（{@code item_} 前缀串；DB 仍存 {@code long}）。 */
    public String nextItemIdText() {
        return itemIdText(nextItemId());
    }

    /** 收藏号（{@code fav_} 前缀，落 {@code favorite_YYYYMM.favorite_id}）。 */
    public String nextFavoriteId() {
        return FAVORITE_PREFIX + delegate.nextId(FAVORITE_BIZ_TAG);
    }

    /** 询价单号（{@code inq_} 前缀，落 {@code inquiry.inquiry_id}）。 */
    public String nextInquiryId() {
        return INQUIRY_PREFIX + delegate.nextId(INQUIRY_BIZ_TAG);
    }

    /** 秒杀凭证号（{@code skv_} 前缀；凭证本身只落 Redis，不入库）。 */
    public String nextSeckillVoucher() {
        return VOUCHER_PREFIX + delegate.nextId(SECKILL_BIZ_TAG);
    }

    /** 商品号输出口径的唯一实现：{@code item_} + 十进制串（防 JS 大数精度）。 */
    public static String itemIdText(long itemId) {
        return ITEM_PREFIX + itemId;
    }

    /**
     * 号段标签直取（跨业务复用时报文常量，如后续秒杀活动号 {@code act_}）。
     *
     * @param bizTag 号段标签
     */
    @Override
    public long nextId(String bizTag) {
        return delegate.nextId(bizTag);
    }

    /** 默认标签取号（等价 {@code nextId("default")}，仅接口一致性；业务请用带前缀的方法）。 */
    @Override
    public long nextId() {
        return delegate.nextId();
    }

    /** 当前发号模式：{@code snowflake} | {@code segment}（L2 回拨后为 {@code segment}）。 */
    @Override
    public String mode() {
        return delegate.mode();
    }

    /**
     * 手动续租 workerId 租约（定时任务走同一路径）。
     *
     * @throws IllegalStateException 未通过 {@link #bootstrap} 装配（无租约可续）
     */
    public void renewWorkerLease() {
        if (workerIdRegistry == null) {
            throw new IllegalStateException("未通过 bootstrap 装配，无 workerId 租约可续");
        }
        workerIdRegistry.renew();
    }

    /** 停止续租线程（容器关闭时调用；发号器本身无其他资源）。 */
    @Override
    public void close() {
        if (renewer != null) {
            renewer.shutdownNow();
        }
    }
}