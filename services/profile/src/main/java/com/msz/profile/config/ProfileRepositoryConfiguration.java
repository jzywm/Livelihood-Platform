package com.msz.profile.config;

import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.repository.BehaviorEventDao;
import com.msz.profile.repository.HabitRecomputeDao;
import com.msz.profile.repository.ProfileAuditDao;
import com.msz.profile.repository.ProfileAuthDao;
import com.msz.profile.repository.ProfileDao;
import com.msz.profile.repository.ProfileDaoSupport;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Lazy;

/**
 * PROFILE 持久化装配（design D2 / D10）：暴露共享 {@link SqlSessionFactory} 与各 DAO {@code @Bean}
 * （DAO 数量以本类实际注册的 {@code @Bean} 为准，不在此写死）。
 *
 * <p><b>不扫包</b>：DAO 是普通类（无 Spring 注解），Mapper 由 {@link ProfileDaoSupport} 显式注册到
 * MyBatis {@code Configuration}；本类只做「构造 + 注册」，<b>不引 {@code mybatis-spring}、
 * 不配 {@code @MapperScan}、不建事务管理器</b>——事务边界由 DAO 方法自己持有（design D1/D5）。</p>
 *
 * <p><b>DataSource 为何是 {@code @Lazy}</b>：G1 的 {@code ProfileContextTest} 在无外部库时排除
 * {@code DataSourceAutoConfiguration} 并断言容器内没有真实 {@code DataSource}；这里注入延迟代理，
 * 工厂构建期不取连接（MyBatis 首次执行语句才 {@code getConnection()}），因此「Web 层 + 配置」仍可
 * 独立装配，真实运行时首次取连接会解析为 Spring Boot 装配的数据源。</p>
 *
 * <p>依赖方向：{@code config/} → {@code repository/} + {@code infrastructure/crypto}（依赖图的
 * 唯一入口），任何业务包都不 import {@code config}。密文 TypeHandler 复用
 * {@link ProfileCryptoConfiguration} 的实例 Bean（密钥缺失时启动即失败）。</p>
 */
@Configuration(proxyBeanMethods = false)
public class ProfileRepositoryConfiguration {

    /**
     * PROFILE 全部数据表共享的 MyBatis 工厂：驼峰映射、{@code LocalCacheScope.STATEMENT}、密文 TypeHandler 实例、
     * 全部注解式 Mapper（数量以 {@code ProfileDaoSupport#factory} 实际注册为准）与 2 个按月分表拦截器都在此注册
     * （装配单测以 {@code configuration.hasMapper} 与 {@code configuration.getInterceptors()} 断言）。
     */
    @Bean
    public SqlSessionFactory sqlSessionFactory(
            @Lazy DataSource dataSource, EncryptedStringTypeHandler encryptedStringTypeHandler) {
        return new ProfileDaoSupport(encryptedStringTypeHandler).factory(dataSource);
    }

    @Bean
    public ProfileDao profileDao(SqlSessionFactory sqlSessionFactory) {
        return new ProfileDao(sqlSessionFactory);
    }

    @Bean
    public ProfileAuthDao profileAuthDao(SqlSessionFactory sqlSessionFactory) {
        return new ProfileAuthDao(sqlSessionFactory);
    }

    @Bean
    public ProfileAuditDao profileAuditDao(SqlSessionFactory sqlSessionFactory) {
        return new ProfileAuditDao(sqlSessionFactory);
    }

    /** 行为事件域 DAO（两张月表同事务：判重 → 写事件 → 幂等累加聚合；任务 2.2）。 */
    @Bean
    public BehaviorEventDao behaviorEventDao(SqlSessionFactory sqlSessionFactory) {
        return new BehaviorEventDao(sqlSessionFactory);
    }

    /** 习惯重算 DAO（读日聚合窗口 + 覆盖写习惯/因素两张主表；任务 3.1）。 */
    @Bean
    public HabitRecomputeDao habitRecomputeDao(SqlSessionFactory sqlSessionFactory) {
        return new HabitRecomputeDao(sqlSessionFactory);
    }
}