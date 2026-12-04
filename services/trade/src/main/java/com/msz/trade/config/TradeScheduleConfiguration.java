package com.msz.trade.config;

import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.StockBackfillOutlet;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.schedule.OrderAutoFlowService;
import com.msz.trade.application.schedule.TaskLease;
import com.msz.trade.infrastructure.schedule.JdbcTaskLease;
import com.msz.trade.infrastructure.schedule.OrderAutoFlowScheduler;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.ScheduledTaskLeaseDao;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 履约时效自动流转的装配（任务 5.1 / design D4）：{@code @EnableScheduling} 的唯一开点
 * + 租约、扫描用例与定时器的三个 Bean。
 *
 * <p><b>调度默认开启</b>：本变更是「一次性做完」，不设 {@code enabled} 开关（父裁决）；
 * 频率与阈值走 {@code trade.schedule.*}（{@link TradeScheduleProperties}，缺省 60s 一轮、
 * 15 分钟 / 48 小时阈值、单轮 100 行）。</p>
 *
 * <p><b>为什么 {@code @EnableScheduling} 在这里而不是启动类</b>：启动类只做 {@code SpringApplication.run}
 * 与包扫描（{@code com.msz.trade} 已覆盖 config 包），把调度基础设施的开关收在装配层，
 * 启动类保持「零业务开关」；同时切片测试（{@code @WebMvcTest}）不加载 config，不会被后台扫描打扰。</p>
 *
 * <p><b>全部 Bean 标 {@link ConditionalOnMissingBean}</b>：与 {@code TradeOrderConfiguration} 同口径，
 * 测试可注册同类型替身（内存租约、记录型出口）而不出现两个候选。</p>
 *
 * <p><b>持有者取 {@code trade.instance-id}</b>（E-47）：它本来就是「实例标识 / 持有者校验」的配置，
 * 不新增第二个实例标识键；多副本必须互不相同（同名的两个副本会互相认为「租约是我的」——
 * 这是 E-47 已明令的部署约束，代码不重复兜底）。</p>
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@EnableConfigurationProperties(TradeScheduleProperties.class)
public class TradeScheduleConfiguration {

    /**
     * 数据库租约（design D4；父裁决 G5）：不依赖 Redis，判定只看
     * 「行存在 && holder = 自己 && expires_at > NOW(3)」。
     *
     * @param leaseDao {@code scheduled_task_lease} 的 DAO
     * @return 租约实现
     */
    @Bean
    @ConditionalOnMissingBean(TaskLease.class)
    public TaskLease tradeTaskLease(ScheduledTaskLeaseDao leaseDao) {
        return new JdbcTaskLease(leaseDao);
    }

    /**
     * 扫描用例：两条自动动作（超时关单 / 超期自动确认）的唯一编排点。
     *
     * @param orderDao            订单写 DAO（条件更新 + 同事务事件/托管）
     * @param orderMonthLocator   现有月表目录（逐月扫描，禁用 UNION）
     * @param splitPort           分账出口（自动确认放款后触发，best-effort）
     * @param stockBackfillOutlet 库存回补唯一出口（超时关单触发，同一订单只一次）
     * @param tradeIdGenerator    雪花号源（系统事件号）
     * @param properties          调度属性（阈值 + 单轮扫描量）
     * @return 扫描用例
     */
    @Bean
    @ConditionalOnMissingBean(OrderAutoFlowService.class)
    public OrderAutoFlowService orderAutoFlowService(OrderDao orderDao,
                                                     OrderMonthLocator orderMonthLocator,
                                                     SplitPort splitPort,
                                                     StockBackfillOutlet stockBackfillOutlet,
                                                     IdGenerator tradeIdGenerator,
                                                     TradeScheduleProperties properties) {
        return new OrderAutoFlowService(orderDao, orderMonthLocator, splitPort, stockBackfillOutlet,
                tradeIdGenerator, properties.toPolicy());
    }

    /**
     * 定时触发点：{@code @Scheduled} + 租约闸门（抢到才跑、跑完释放、异常不外泄）。
     *
     * @param taskLease          任务租约
     * @param orderAutoFlowService 扫描用例
     * @param orderProperties    订单属性（取 {@code trade.instance-id} 作租约持有者）
     * @param properties         调度属性（租约存活时长）
     * @return 定时器
     */
    @Bean
    @ConditionalOnMissingBean(OrderAutoFlowScheduler.class)
    public OrderAutoFlowScheduler orderAutoFlowScheduler(TaskLease taskLease,
                                                         OrderAutoFlowService orderAutoFlowService,
                                                         TradeOrderProperties orderProperties,
                                                         TradeScheduleProperties properties) {
        return new OrderAutoFlowScheduler(taskLease, orderAutoFlowService,
                orderProperties.effectiveInstanceId(), properties.effectiveLeaseTtl());
    }
}