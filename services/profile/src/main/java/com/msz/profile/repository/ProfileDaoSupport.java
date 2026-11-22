package com.msz.profile.repository;

import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import java.util.Objects;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;

/**
 * PROFILE 数据层手动装配（design D2 / D10）：拼 {@link Configuration} 并产出 {@link SqlSessionFactory}。
 *
 * <p><b>不引 {@code mybatis-spring}、不配 {@code @MapperScan}</b>：{@code services/profile/pom.xml}
 * 只依赖 mybatis 核心，与 CRED / ACC 同口径（手写工厂 + 注解式 Mapper + DAO，事务边界由 DAO
 * 方法自己持有；design D1 的裁决）。</p>
 *
 * <p><b>注册内容</b>：</p>
 * <ul>
 *   <li>驼峰映射（{@code mapUnderscoreToCamelCase}）：列名 {@code account_id} ↔ 属性 {@code accountId}；</li>
 *   <li>{@link LocalCacheScope#STATEMENT}：关闭会话级一级缓存，每次查询都真实读库；</li>
 *   <li>{@link EncryptedStringTypeHandler} 的<b>实例</b>注册：SQL 里的
 *       {@code #{...,typeHandler=com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler}}
 *       与 {@code @Result(typeHandler = EncryptedStringTypeHandler.class)} 经
 *       {@code getMappingTypeHandler(Class)} 命中该实例，从而拿到构造注入的 {@code AesGcmCipher}。
 *       以 {@code CharSequence} 为显式 javaType 注册，刻意不覆盖 {@code String} 的默认 handler；</li>
 *   <li>3 个注解式 Mapper（{@code er.md} §6.1~§6.3 一表一个）。</li>
 * </ul>
 *
 * <p><b>本类不建连接池、不做事务管理</b>：{@link DataSource} 由 Spring Boot 数据源装配注入；
 * 事务边界见各 DAO 方法（读用例一方法一 session，跨表写用例一方法一 session 一次 commit）。</p>
 */
public final class ProfileDaoSupport {

    /** MyBatis 环境标识：只用于日志/诊断，无业务含义。 */
    private static final String ENVIRONMENT_ID = "profile";

    private final EncryptedStringTypeHandler encryptedStringTypeHandler;

    /**
     * @param encryptedStringTypeHandler 由 {@code config/ProfileCryptoConfiguration} 注入的密文
     *                                   TypeHandler 实例（依赖 {@code AesGcmCipher}，不能由 MyBatis
     *                                   反射无参构造）
     */
    public ProfileDaoSupport(EncryptedStringTypeHandler encryptedStringTypeHandler) {
        this.encryptedStringTypeHandler = Objects.requireNonNull(
                encryptedStringTypeHandler, "encryptedStringTypeHandler");
    }

    /**
     * 构建 3 表共享的 {@link SqlSessionFactory}。
     *
     * <p>构建过程不打开数据库连接（连接在 {@code openSession()} 后首次执行语句时才取），
     * 因此装配单测可用 mock {@link DataSource} 验 mapper 注册与配置项。</p>
     *
     * @param dataSource PROFILE 真实数据源（由装配层注入）
     * @return 已注册 3 个 Mapper 的工厂
     */
    public SqlSessionFactory factory(DataSource dataSource) {
        Objects.requireNonNull(dataSource, "dataSource");
        Configuration configuration = new Configuration(
                new Environment(ENVIRONMENT_ID, new JdbcTransactionFactory(), dataSource));
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setLocalCacheScope(LocalCacheScope.STATEMENT);
        configuration.getTypeHandlerRegistry().register(CharSequence.class, encryptedStringTypeHandler);
        configuration.addMapper(ProfileMapper.class);
        configuration.addMapper(ProfileAuthMapper.class);
        configuration.addMapper(ProfileAuditMapper.class);
        return new SqlSessionFactoryBuilder().build(configuration);
    }
}