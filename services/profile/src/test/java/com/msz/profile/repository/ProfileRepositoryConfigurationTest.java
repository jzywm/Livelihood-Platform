package com.msz.profile.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.msz.profile.config.ProfileRepositoryConfiguration;
import com.msz.profile.infrastructure.crypto.AesGcmCipher;
import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.infrastructure.crypto.FixedKeyProvider;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 任务 2.3 验收：装配单测断言 factory 内 3 个 Mapper 均已注册、驼峰映射与
 * {@code LocalCacheScope.STATEMENT} 生效；{@code @Bean} 装配能拿到 3 个 DAO。
 *
 * <p><b>不依赖真实 MySQL</b>：{@link org.apache.ibatis.session.SqlSessionFactoryBuilder} 构建
 * 工厂时不打开连接，故注入 mock {@code DataSource} 即可验装配。逐个 {@code configuration.getMapper(...)}
 * 会构建 Mapper 代理并解析全部注解 SQL，等价于应用启动期的「MyBatis 绑定」检查——绑定错误会在这里抛
 * {@code BindingException}/{@code TypeException}，而不是拖到真实启动。</p>
 */
class ProfileRepositoryConfigurationTest {

    /** 3 个注解式 Mapper（{@code er.md} §6.1~§6.3 一表一个）。 */
    private static final List<Class<?>> MAPPERS = List.of(
            ProfileMapper.class, ProfileAuthMapper.class, ProfileAuditMapper.class);

    @Test
    @DisplayName("工厂注册 3 个 Mapper，启用驼峰映射与 LocalCacheScope.STATEMENT，密文 TypeHandler 为实例")
    void factoryRegistersAllMappersAndRequiredSettings() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext(
                ProfileRepositoryConfiguration.class, TestDependencies.class)) {
            SqlSessionFactory factory = context.getBean(SqlSessionFactory.class);
            org.apache.ibatis.session.Configuration configuration = factory.getConfiguration();

            assertThat(configuration.isMapUnderscoreToCamelCase())
                    .as("列名 account_id ↔ 属性 accountId 依赖驼峰映射（design D2）")
                    .isTrue();
            assertThat(configuration.getLocalCacheScope())
                    .as("关闭会话级一级缓存，避免同会话先读后写读到旧快照")
                    .isEqualTo(LocalCacheScope.STATEMENT);
            assertThat(configuration.getTypeHandlerRegistry()
                    .getMappingTypeHandler(EncryptedStringTypeHandler.class))
                    .as("密文 TypeHandler 必须以实例注册，注解里的 typeHandler=类名才能命中注入的 cipher")
                    .isSameAs(context.getBean(EncryptedStringTypeHandler.class));

            for (Class<?> mapper : MAPPERS) {
                assertThat(configuration.hasMapper(mapper))
                        .as("factory 必须已注册 %s", mapper.getSimpleName())
                        .isTrue();
                assertThat(configuration.getMapper(mapper, mock(SqlSession.class)))
                        .as("%s 的 Mapper 代理必须可构建（注解 SQL 绑定无误）", mapper.getSimpleName())
                        .isNotNull();
                assertThat(configuration.getMappedStatementNames())
                        .as("%s 至少要解析出 1 条 MappedStatement", mapper.getSimpleName())
                        .anyMatch(name -> name.startsWith(mapper.getName() + "."));
            }
            assertThat(MAPPERS).hasSize(3);
        }
    }

    @Test
    @DisplayName("@Bean 装配暴露 3 个 DAO（不扫包、不引 mybatis-spring）")
    void exposesThreeDaoBeans() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext(
                ProfileRepositoryConfiguration.class, TestDependencies.class)) {
            assertThat(Arrays.asList(
                    context.getBean(ProfileDao.class),
                    context.getBean(ProfileAuthDao.class),
                    context.getBean(ProfileAuditDao.class)))
                    .hasSize(3)
                    .doesNotContainNull();
        }
    }

    /** 测试专用依赖：mock 数据源 + 真实可用的密文 TypeHandler（固定测试密钥，不读环境变量）。 */
    @Configuration(proxyBeanMethods = false)
    static class TestDependencies {

        @Bean
        DataSource dataSource() {
            return mock(DataSource.class);
        }

        @Bean
        EncryptedStringTypeHandler encryptedStringTypeHandler() {
            byte[] keyBytes = new byte[32];
            Arrays.fill(keyBytes, (byte) 7);
            SecretKey key = new SecretKeySpec(keyBytes, "AES");
            AesGcmCipher cipher = new AesGcmCipher(new FixedKeyProvider("k1", Map.of("k1", key)));
            return new EncryptedStringTypeHandler(cipher, true);
        }
    }
}