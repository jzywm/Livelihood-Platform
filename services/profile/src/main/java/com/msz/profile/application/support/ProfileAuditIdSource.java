package com.msz.profile.application.support;

import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenException;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.SnowflakeIdGenerator;
import org.springframework.stereotype.Component;

/**
 * 画像服务<b>全服务唯一的审计 ID 源</b>：为 {@code profile_audit.audit_id} 发雪花 ID
 * （{@code er.md} §5.4「{@code profile_audit.audit_id} = bigint 雪花 ID，由 infra-idgen 发号」）。
 *
 * <p><b>为什么不是一个 {@code config/} 里的 Bean</b>：本组写域不含 {@code config/**}
 * （父 agent 裁决：不新增 config Bean），而 {@code ProfileMeService} 必须拿到发号能力才能把审计
 * 与状态变更写进同一事务。因此本类以 {@code @Component} 形态落在应用层支撑位，由组件扫描装配；
 * 四个与 {@code application.port} 无关的构造参数（号段源 / 告警 / 指标）在此就地给出。</p>
 *
 * <p><b>必须复用</b>：画像四权的其它写入点（{@code POST /profile/me/opt-out}、
 * {@code DELETE /profile/me}、{@code PUT /profile/auth}）都<b>只能</b>注入本类取审计 ID，
 * <b>不得</b>各自 {@code new SnowflakeIdGenerator(...)}——同一 workerId 的两个雪花实例在同毫秒内
 * 会发出重复 ID（各自独立维护 sequence），审计主键会撞车。</p>
 *
 * <p><b>workerId</b>：从环境变量 {@value #WORKER_ID_ENV} 读取（十进制，雪花取值范围由
 * {@link SnowflakeIdGenerator} 校验），未配置或空白时取默认值 {@value #DEFAULT_WORKER_ID}
 * （ACC 用 1，画像取 2，避免同机多服务同 workerId）。非法值启动即失败，不静默降级。</p>
 *
 * <p><b>纯雪花轨</b>：M1 不部署 {@code id_allocator} 号段表（不为本变更新建表），号段源按
 * L3「不可用即快速失败」实现；只有时钟回拨超过预算 W 时才会走到号段兜底，此时拒绝发号
 * （{@link IdGenException}），由上层 500 失败，绝不发出可疑 ID。</p>
 *
 * <p>线程安全：{@link SnowflakeIdGenerator#nextId(String)} 自身 synchronized，本类无可变状态。</p>
 */
@Component
public class ProfileAuditIdSource {

    /** workerId 环境变量名（与 {@code docs/联调口径/env.md} 的 {@code PROFILE_*} 口径一致）。 */
    public static final String WORKER_ID_ENV = "PROFILE_WORKER_ID";

    /** 未配置 {@value #WORKER_ID_ENV} 时的默认 workerId（ACC = 1，画像 = 2）。 */
    public static final long DEFAULT_WORKER_ID = 2L;

    /** 审计发号的业务标签（仅用于号段轨分桶；纯雪花轨不消费它）。 */
    private static final String AUDIT_BIZ_TAG = "profile-audit";

    private final IdGenerator idGenerator;

    /** 生产/测试默认构造：workerId 取 {@value #WORKER_ID_ENV}，缺省 {@value #DEFAULT_WORKER_ID}。 */
    public ProfileAuditIdSource() {
        this(workerIdFromEnv());
    }

    /**
     * 指定 workerId 的构造（单测用，避免依赖进程环境变量）。
     *
     * @param workerId 雪花 workerId（0~1023，越界由 {@link SnowflakeIdGenerator} 拒绝）
     */
    ProfileAuditIdSource(long workerId) {
        this.idGenerator = new SnowflakeIdGenerator(
                workerId,
                System::currentTimeMillis,
                bizTag -> {
                    // M1 不部署 id_allocator 号段表：L3 快速失败，不自造 ID、不退化为随机数。
                    throw new IdGenException("号段不可用（PROFILE 未部署 id_allocator 号段表）");
                },
                (level, message) -> {
                    // P0/P1 告警通道由部署侧接入，本变更只保留扩展点。
                },
                new DefaultIdGenMetrics(),
                new SnowflakeIdGenerator.Config());
    }

    /**
     * 发一个审计记录号。
     *
     * @return 全局唯一雪花 ID（{@code profile_audit.audit_id}；API 输出时加 {@code aud_} 前缀）
     * @throws IdGenException 时钟回拨超预算且号段不可用（L3）
     */
    public long nextAuditId() {
        return idGenerator.nextId(AUDIT_BIZ_TAG);
    }

    /** 读取 {@value #WORKER_ID_ENV}；缺失/空白回落默认值，非法值启动即失败。 */
    private static long workerIdFromEnv() {
        String raw = System.getenv(WORKER_ID_ENV);
        if (raw == null || raw.isBlank()) {
            return DEFAULT_WORKER_ID;
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalStateException(
                    WORKER_ID_ENV + " 非法：必须是十进制 workerId（0~1023），实际: " + raw, e);
        }
    }
}