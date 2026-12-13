package com.msz.prod.repository;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import java.util.Objects;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;

/**
 * PROD 数据层手动装配（design D1 / 迁移计划阶段 2）：拼 {@link Configuration} 并产出
 * {@link SqlSessionFactory}——7 张表（{@code er.md} §6.1 ~ §6.8）共用一个工厂。
 *
 * <p><b>不引 {@code mybatis-spring}、不建 {@code @MapperScan}</b>：{@code services/prod/pom.xml} 只依赖
 * MyBatis 核心，与 {@code cred} / {@code profile} 同口径（工厂手写 + 注解式 Mapper + 显式注册）。
 * 装配入口见 {@code config/ShardingConfiguration}。</p>
 *
 * <p><b>注册内容</b>：</p>
 * <ul>
 *   <li>驼峰映射（{@code mapUnderscoreToCamelCase}）：列名 {@code supplier_id} ↔ 属性 {@code supplierId}；</li>
 *   <li>{@link LocalCacheScope#STATEMENT}：关闭会话级一级缓存，每次查询都真实读库，
 *       「写后立即读」（收藏/上架/下架后立刻查询）不会读到旧快照（{@code er.md} §5.5）；</li>
 *   <li>{@link MonthlyShardingInterceptor}：<b>唯一一个</b>实例（{@code tableName=favorite}、
 *       {@code tablePrefix=favorite_}），只改写裸表名 {@code favorite} → {@code favorite_YYYYMM}；
 *       其余 6 张表不分表，故不再注册第二个实例（design D4）；</li>
 *   <li>7 个注解式 Mapper：{@code ItemMapper} / {@code SkuMapper} / {@code FavoriteMapper} /
 *       {@code InquiryMapper} / {@code SeckillActivityMapper} / {@code SeckillSkuMapper} /
 *       {@code SupplierBindingMapper}（{@code er.md} 一表一个）。</li>
 * </ul>
 *
 * <p><b>本类不建连接池、不做事务管理</b>：{@link DataSource} 由装配层注入；事务边界由后续的 DAO /
 * 用例方法自己持有（一方法一 session，跨表写一次 commit）。</p>
 */
public final class ProdDaoSupport {

    /** MyBatis 环境标识：只用于日志/诊断，无业务含义。 */
    public static final String ENVIRONMENT_ID = "prod";

    private final MonthlyShardingInterceptor monthlyShardingInterceptor;

    /**
     * @param monthlyShardingInterceptor 月表路由拦截器（{@code tableName=favorite}），
     *                                   由 {@code config/ShardingConfiguration} 装配并保证全局唯一
     */
    public ProdDaoSupport(MonthlyShardingInterceptor monthlyShardingInterceptor) {
        this.monthlyShardingInterceptor = Objects.requireNonNull(
                monthlyShardingInterceptor, "monthlyShardingInterceptor");
    }

    /**
     * 构建 7 表共享的 {@link SqlSessionFactory}。
     *
     * <p>构建过程不打开数据库连接（连接在 {@code openSession()} 后首次执行语句时才取），
     * 因此装配单测可用 mock {@link DataSource} 验 mapper 注册与配置项。</p>
     *
     * @param dataSource PROD 真实数据源（由装配层注入）
     * @return 已注册 7 个 Mapper 与月表拦截器的工厂
     */
    public SqlSessionFactory factory(DataSource dataSource) {
        Objects.requireNonNull(dataSource, "dataSource");
        Configuration configuration = new Configuration(
                new Environment(ENVIRONMENT_ID, new JdbcTransactionFactory(), dataSource));
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setLocalCacheScope(LocalCacheScope.STATEMENT);
        configuration.addInterceptor(monthlyShardingInterceptor);
        configuration.addMapper(ItemMapper.class);
        configuration.addMapper(SkuMapper.class);
        configuration.addMapper(FavoriteMapper.class);
        configuration.addMapper(InquiryMapper.class);
        configuration.addMapper(SeckillActivityMapper.class);
        configuration.addMapper(SeckillSkuMapper.class);
        configuration.addMapper(SupplierBindingMapper.class);
        return new SqlSessionFactoryBuilder().build(configuration);
    }
}