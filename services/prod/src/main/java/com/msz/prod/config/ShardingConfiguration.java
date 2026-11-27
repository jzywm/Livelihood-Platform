package com.msz.prod.config;

import com.msz.common.redis.StringRedisOps;
import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.prod.infrastructure.idgen.ProdIdGenerator;
import com.msz.prod.infrastructure.idgen.Slf4jIdGenAlert;
import com.msz.prod.repository.ProdDaoSupport;
import java.time.Duration;
import java.util.Properties;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Lazy;

/**
 * PROD 数据接入层装配（design D4 / D11 / D12）：<b>月表路由、MyBatis 工厂、发号器三者的唯一注入点</b>
 * （07 号 G-05 / G-15）。
 *
 * <p><b>为什么这三件事在同一个 config 文件</b>：本变更组的写域只允许新增这一个 {@code config/} 文件，
 * 三件事同属「数据库/号源接入」而非业务配置；后续若要按关注点拆成
 * {@code ProdRepositoryConfiguration} / {@code ProdIdGeneratorConfiguration}，只是移类、不改语义，
 * 也不会有第二个注入点。</p>
 *
 * <p><b>月表路由（D4）</b>：只注册<b>一个</b> {@link MonthlyShardingInterceptor}：
 * {@code tableName=favorite} / {@code tablePrefix=favorite_} / {@code createdAtField=createdAt}。
 * 一个实例只认一张裸表，{@code seckill_*} / {@code supplier_binding} / {@code item} / {@code inquiry}
 * 都不分表，故不再注册第二个实例（多注册会误改其它表名，且插件链序不可控）。</p>
 *
 * <p><b>MyBatis（D1）</b>：{@link SqlSessionFactory} 由 {@link ProdDaoSupport} 手写拼装，
 * <b>不引 {@code mybatis-spring}、不建 {@code @MapperScan}</b>；6 个注解式 Mapper 在
 * {@code ProdDaoSupport#factory} 里显式注册。</p>
 *
 * <p><b>发号（D11）</b>：{@link ProdIdGenerator} 装配时即领 workerId（{@code acquire}）并按 30s
 * 定时续租（租约 60s），号段轨 {@code JdbcSegmentSource} 兜底时钟回拨 L2。该 Bean 标 {@link Lazy}：
 * 与 {@code ProdConfiguration} 的 Redis 懒加载口径一致——容器启动不拨号，<b>首次取号时</b>才与 Redis
 * 建链（无 Redis 的构建机 / 单测仍可起容器；真实运行领不到 workerId 时按 P0 拒绝发号，不静默降级）。</p>
 */
@Configuration(proxyBeanMethods = false)
public class ShardingConfiguration {

    /** 缺省续租间隔（秒）：租约 60s，续租 30s（er.md §5.4 / design D11）。 */
    private static final long RENEW_INTERVAL_SECONDS = 30L;

    /**
     * 月表路由拦截器（全局唯一）：裸表名 {@code favorite} → {@code favorite_YYYYMM}。
     *
     * <p>裸表名写 {@code favorite}（不写 {@code prod.favorite}）：拦截器按词边界匹配，
     * 带库名前缀会让匹配面与 SQL 实际形态不一致。</p>
     */
    @Bean
    public MonthlyShardingInterceptor monthlyShardingInterceptor() {
        MonthlyShardingInterceptor interceptor = new MonthlyShardingInterceptor("createdAt");
        Properties properties = new Properties();
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_NAME, "favorite");
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_TABLE_PREFIX, "favorite_");
        properties.setProperty(MonthlyShardingInterceptor.PROPERTY_CREATED_AT_FIELD, "createdAt");
        interceptor.setProperties(properties);
        return interceptor;
    }

    /**
     * 6 表共享的 MyBatis 工厂（驼峰映射、{@code LocalCacheScope.STATEMENT}、6 个 Mapper、
     * 唯一一个月表拦截器）。
     *
     * <p>构建期不打开连接；{@link DataSource} 由 Boot 的 {@code spring.datasource} 自动配置提供。</p>
     */
    @Bean
    public SqlSessionFactory prodSqlSessionFactory(DataSource dataSource,
                                                  MonthlyShardingInterceptor monthlyShardingInterceptor) {
        return new ProdDaoSupport(monthlyShardingInterceptor).factory(dataSource);
    }

    /**
     * 发号器（懒加载）：{@code item} / {@code favorite} / {@code inquiry} / {@code seckill} 四个 bizTag
     * 共用雪花号源，前缀由 {@link ProdIdGenerator} 在应用层拼。
     *
     * <p>实例标识取 {@code prod-<pid>}：同一进程内 {@code acquire} 只续租，重启后重新 {@code INCR}
     * 领新号（旧租约 60s 到期自动释放），因此无需新增环境变量。</p>
     */
    @Bean
    @Lazy
    public ProdIdGenerator prodIdGenerator(DataSource dataSource, @Lazy StringRedisOps stringRedisOps) {
        String instanceId = "prod-" + ProcessHandle.current().pid();
        return ProdIdGenerator.bootstrap(dataSource, stringRedisOps, new Slf4jIdGenAlert(), instanceId,
                Duration.ofSeconds(RENEW_INTERVAL_SECONDS));
    }
}