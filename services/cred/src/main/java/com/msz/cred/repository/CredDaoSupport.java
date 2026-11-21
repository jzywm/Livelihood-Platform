package com.msz.cred.repository;

import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import java.util.Objects;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;

/**
 * CRED 数据层手动装配（design D2）：拼 {@link Configuration} 并产出 {@link SqlSessionFactory}。
 *
 * <p><b>不引 {@code mybatis-spring}</b>：{@code services/cred/pom.xml} 只依赖 mybatis 核心，
 * 与 {@code acc} 同口径（dao 层手写工厂 + 注解式 Mapper + DAO，事务边界由 DAO 方法自己持有）。</p>
 *
 * <p><b>注册内容</b>：</p>
 * <ul>
 *   <li>驼峰映射（{@code mapUnderscoreToCamelCase}）：列名 {@code merchant_id} ↔ 属性 {@code merchantId}；</li>
 *   <li>{@link LocalCacheScope#STATEMENT}：关闭会话级一级缓存，每次查询都真实读库，
 *       避免同一 {@code SqlSession} 内先读后写仍读到旧快照（与 {@code acc} 同口径）；</li>
 *   <li>{@link EncryptedStringTypeHandler} 的<b>实例</b>注册：SQL 里的
 *       {@code #{...,typeHandler=com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler}}
 *       与 {@code @Result(typeHandler = EncryptedStringTypeHandler.class)} 经
 *       {@code getMappingTypeHandler(Class)} 命中该实例，从而拿到构造注入的 {@code AesGcmCipher}。
 *       以 {@code CharSequence} 为显式 javaType 注册，刻意不覆盖 {@code String} 的默认 handler
 *       （避免全库字符串被加密）；</li>
 *   <li>8 个注解式 Mapper（{@code er.md} §6.1~§6.8 一表一个）。</li>
 * </ul>
 *
 * <p><b>本类不建连接池、不做事务管理</b>：{@link DataSource} 由 {@code config/CredConfiguration}
 * 注入；事务边界见各 DAO 方法（读用例一方法一 session，跨表写用例一方法一 session 一次 commit）。</p>
 */
public final class CredDaoSupport {

    /** MyBatis 环境标识：只用于日志/诊断，无业务含义。 */
    private static final String ENVIRONMENT_ID = "cred";

    private final EncryptedStringTypeHandler encryptedStringTypeHandler;

    /**
     * @param encryptedStringTypeHandler 由 {@code config/CryptoConfiguration} 注入的密文 TypeHandler
     *                                   实例（依赖 {@code AesGcmCipher}，不能由 MyBatis 反射无参构造）
     */
    public CredDaoSupport(EncryptedStringTypeHandler encryptedStringTypeHandler) {
        this.encryptedStringTypeHandler = Objects.requireNonNull(
                encryptedStringTypeHandler, "encryptedStringTypeHandler");
    }

    /**
     * 构建 8 表共享的 {@link SqlSessionFactory}。
     *
     * <p>构建过程不打开数据库连接（连接在 {@code openSession()} 后首次执行语句时才取），
     * 因此装配单测可用 mock {@link DataSource} 验 mapper 注册与配置项。</p>
     *
     * @param dataSource CRED 真实数据源（由装配层注入）
     * @return 已注册 8 个 Mapper 的工厂
     */
    public SqlSessionFactory factory(DataSource dataSource) {
        Objects.requireNonNull(dataSource, "dataSource");
        Configuration configuration = new Configuration(
                new Environment(ENVIRONMENT_ID, new JdbcTransactionFactory(), dataSource));
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setLocalCacheScope(LocalCacheScope.STATEMENT);
        configuration.getTypeHandlerRegistry().register(CharSequence.class, encryptedStringTypeHandler);
        configuration.addMapper(MerchantMapper.class);
        configuration.addMapper(MerchantArchiveMapper.class);
        configuration.addMapper(PriceListMapper.class);
        configuration.addMapper(CommitmentMapper.class);
        configuration.addMapper(PersonMapper.class);
        configuration.addMapper(CertificateMapper.class);
        configuration.addMapper(CreditScoreMapper.class);
        configuration.addMapper(RedBlackMapper.class);
        return new SqlSessionFactoryBuilder().build(configuration);
    }

    /**
     * 写语句 0 行时的统一翻译（design D13：不新增错误码）。
     *
     * <p>只处理「条件更新未命中」这一确定语义：版本锁/状态锁未命中 → 3007；唯一键/重复类
     * 的幂等插入未命中（{@code INSERT ... ON DUPLICATE KEY UPDATE 主键=主键} 返回 0）→ 3008。
     * 其他写语句 0 行不代表业务冲突，不在此处翻译。</p>
     *
     * @param rows    受影响行数
     * @param code    平台既有业务码（3007 / 3008）
     * @param message 面向调用方的中文说明（不含敏感明文）
     */
    public static void requireRowsAffected(int rows, int code, String message) {
        if (rows == 0) {
            throw new CredBusinessException(code, message);
        }
    }
}