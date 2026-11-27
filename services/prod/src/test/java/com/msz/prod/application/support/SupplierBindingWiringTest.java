package com.msz.prod.application.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.config.ShardingConfiguration;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Bean;
import org.springframework.stereotype.Service;

/**
 * 组 6 前置接线验收：{@link SupplierBindingResolver} 是 Spring Bean，且构造依赖
 * {@link SqlSessionFactory} 由 {@code config/ShardingConfiguration} 的 {@code @Bean} 提供。
 *
 * <p>组 4 的写域没有合适装配点，故按任务要求给解析器补 {@link Service} 注解、不改 {@code config/}；
 * 本测试用结构断言钉住这两点——类上有 {@code @Service}、唯一构造器只要 {@code SqlSessionFactory}，
 * 而该类型的 Bean 由既有 {@code prodSqlSessionFactory} 产出，因此容器可以完成构造器注入。</p>
 */
class SupplierBindingWiringTest {

    @Test
    @DisplayName("SupplierBindingResolver 带 @Service，唯一构造器只依赖 SqlSessionFactory")
    void resolverIsSpringServiceWithSessionFactoryConstructor() {
        assertThat(SupplierBindingResolver.class.isAnnotationPresent(Service.class))
                .as("解析器必须可由容器扫描为 Bean（组 4 写域无装配点）")
                .isTrue();

        Constructor<?>[] constructors = SupplierBindingResolver.class.getConstructors();
        assertThat(constructors).hasSize(1);
        assertThat(constructors[0].getParameterTypes())
                .as("构造依赖必须是容器里已有的 SqlSessionFactory（ProdDaoSupport 产出）")
                .containsExactly(SqlSessionFactory.class);
    }

    @Test
    @DisplayName("ShardingConfiguration 以 @Bean 暴露 prodSqlSessionFactory(SqlSessionFactory)")
    void shardingConfigurationProvidesSqlSessionFactoryBean() throws NoSuchMethodException {
        Method factory = ShardingConfiguration.class.getMethod(
                "prodSqlSessionFactory", DataSource.class, com.msz.common.sharding.MonthlyShardingInterceptor.class);

        assertThat(factory.isAnnotationPresent(Bean.class))
                .as("SqlSessionFactory 的唯一装配点必须是 @Bean 方法")
                .isTrue();
        assertThat(factory.getReturnType()).isEqualTo(SqlSessionFactory.class);
    }
}