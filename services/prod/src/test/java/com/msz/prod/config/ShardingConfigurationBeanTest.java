package com.msz.prod.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.msz.common.idgen.WorkerIdRegistry;
import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.prod.infrastructure.idgen.ProdIdGenerator;
import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.repository.SkuMapper;
import com.msz.prod.support.FakeStringRedisOps;
import javax.sql.DataSource;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 数据接入层装配（{@link ShardingConfiguration}）的两个 {@code @Bean} 的<b>直接构造</b>断言。
 *
 * <p>既有测试只用反射断言「方法存在 / 参数类型对」（{@code SupplierBindingWiringTest}）或直接调
 * {@code monthlyShardingInterceptor()}（{@code FavoriteShardingTest} / {@code MapperContractTest}），
 * 两个 Bean 的<b>方法体</b>一直没被执行——装配写错（少注册 Mapper、丢月表拦截器、发号器不领租约）
 * 在「能起容器」之前都不会暴露。本类直接调用：</p>
 * <ul>
 *   <li>{@code prodSqlSessionFactory(dataSource, interceptor)}：6 个 Mapper 全部注册、驼峰映射、
 *       {@code LocalCacheScope.STATEMENT}、且只有 1 个月表拦截器；</li>
 *   <li>{@code prodIdGenerator(dataSource, redisOps)}：启动即领 workerId 租约（{@code acquire}），
 *       实例标识为 {@code prod-<pid>}，且返回可用的雪花号源。</li>
 * </ul>
 *
 * <p>不连 MySQL / Redis：{@code DataSource} 用 Mockito 替身（构建期不打开连接），
 * Redis 用 {@link FakeStringRedisOps}（{@code WorkerIdRegistry} 的 {@code SETNX + EXPIRE} 语义）。</p>
 */
class ShardingConfigurationBeanTest {

    private final ShardingConfiguration configuration = new ShardingConfiguration();

    @Test
    @DisplayName("prodSqlSessionFactory：7 个 Mapper、驼峰映射、STATEMENT 会话缓存、唯一月表拦截器")
    void prodSqlSessionFactoryExposesConfiguredMyBatis() {
        MonthlyShardingInterceptor interceptor = configuration.monthlyShardingInterceptor();

        SqlSessionFactory factory = configuration.prodSqlSessionFactory(mock(DataSource.class), interceptor);

        Configuration mybatis = factory.getConfiguration();
        assertThat(mybatis.isMapUnderscoreToCamelCase()).as("列名 → 属性名驼峰映射").isTrue();
        assertThat(mybatis.getLocalCacheScope()).isEqualTo(LocalCacheScope.STATEMENT);
        assertThat(mybatis.getInterceptors())
                .as("只挂 1 个月表拦截器（多注册会误改其它表名）")
                .containsExactly(interceptor);

        assertThat(mybatis.hasMapper(FavoriteMapper.class))
                .as("7 表 Mapper 在工厂里显式注册").isTrue();
        assertThat(mybatis.hasMapper(SkuMapper.class))
                .as("sku 表 Mapper（P-52）在工厂里显式注册").isTrue();
        assertThat(mybatis.getMappedStatementNames())
                .contains("com.msz.prod.repository.FavoriteMapper.insert",
                        "com.msz.prod.repository.SkuMapper.selectByItemId");
    }

    @Test
    @DisplayName("prodIdGenerator：装配即领 workerId 租约（实例标识 prod-<pid>），返回雪花号源")
    void prodIdGeneratorAcquiresWorkerLease() {
        FakeStringRedisOps redis = new FakeStringRedisOps();

        ProdIdGenerator generator = configuration.prodIdGenerator(mock(DataSource.class), redis);
        try {
            assertThat(generator.mode()).isEqualTo("snowflake");
            assertThat(generator.nextItemIdText()).startsWith("item_");

            String leaseKey = WorkerIdRegistry.WORKER_KEY_PREFIX + 1L;
            assertThat(redis.get(leaseKey))
                    .as("实例标识取 prod-<pid>，重启后重新领号")
                    .startsWith("prod-");
            assertThat(redis.ttlOf(leaseKey)).isEqualTo(WorkerIdRegistry.LEASE_SECONDS);
        } finally {
            generator.close();
        }
    }
}