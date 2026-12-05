package com.msz.delivery.config;

import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenAlert;
import com.msz.common.idgen.IdGenException;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.SegmentSource;
import com.msz.common.idgen.SnowflakeIdGenerator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 建单链路的号源装配（任务 4.1：配送单号 {@code D-} 前缀 + 事件雪花 ID）。
 *
 * <p><b>为什么需要号源</b>：{@code delivery_order.order_id} 是 {@code D-} 前缀业务号
 * （{@code er.md} §6.1，全仓口径同 TRADE 的 {@code O-} + 雪花），
 * {@code delivery_order_event.event_id} 是雪花 ID；两者必须全局唯一，不能拿时间戳/随机数凑。</p>
 *
 * <p><b>workerId 固定 0</b>：本期单实例演示（{@code DeliveryProperties} 的键已由任务 2.1 定稿、
 * 本组不新增配置键），故不引入 {@code worker-id} 配置项。多副本部署前必须按实例分配 worker 号，
 * 否则同毫秒序列可能撞车——届时新增 {@code delivery.worker-id} 并在 {@code doc/联调口径/env.md} 登记。</p>
 *
 * <p><b>号段轨不可用</b>：{@code V1__delivery_schema.sql} 只建 4 张业务表，没有 {@code id_allocator}
 * （{@code _common} 的 {@code JdbcSegmentSource} 依赖该表）。雪花时钟回拨超出预算时本应切号段轨，
 * 本期没有该表，故让 {@link SegmentSource} 抛 {@link IdGenException} fast-fail（L3 语义）：
 * 宁可拒绝建单，也不发可能重复的号。</p>
 */
@Configuration
public class DeliveryOrderConfiguration {

    /** 本期单实例演示 worker 号（多副本上线前必须改为按实例注入，见类注释）。 */
    static final long DEMO_WORKER_ID = 0L;

    private static final Logger log = LoggerFactory.getLogger(DeliveryOrderConfiguration.class);

    /**
     * 雪花 + 号段双轨号源（配送单号与事件 ID 共用；前缀由应用层拼）。
     *
     * @return {@link SnowflakeIdGenerator}；L2 号段轨在本期 fast-fail
     */
    @Bean
    @ConditionalOnMissingBean(IdGenerator.class)
    public IdGenerator deliveryIdGenerator() {
        IdGenAlert alert = (level, message) -> log.warn("DELIVERY 发号告警 level={} message={}", level, message);
        SegmentSource noSegmentTable = bizTag -> {
            throw new IdGenException("DELIVERY 本期未建 id_allocator 号段表（V1 仅 4 张业务表），"
                    + "雪花时钟回拨超预算后无法切号段轨：bizTag=" + bizTag);
        };
        return new SnowflakeIdGenerator(DEMO_WORKER_ID, System::currentTimeMillis, noSegmentTable,
                alert, new DefaultIdGenMetrics(), new SnowflakeIdGenerator.Config());
    }
}