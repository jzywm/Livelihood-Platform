package com.msz.cred.config;

import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.repository.CertificateDao;
import com.msz.cred.repository.CommitmentDao;
import com.msz.cred.repository.CredDaoSupport;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import com.msz.cred.repository.PriceListDao;
import com.msz.cred.repository.RedBlackDao;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * CRED 持久化装配（design D2）：暴露共享 {@link SqlSessionFactory} 与 8 个 DAO {@code @Bean}。
 *
 * <p><b>不扫包</b>：DAO 是普通类（无 Spring 注解），Mapper 由 {@link CredDaoSupport} 显式注册到
 * MyBatis {@code Configuration}；本类只做「构造 + 注册」，<b>不引 {@code mybatis-spring}、
 * 不配 {@code @MapperScan}、不建事务管理器</b>——事务边界由 DAO 方法自己持有（design D3）。</p>
 *
 * <p>依赖方向：{@code config/} → {@code repository/} + {@code infrastructure/crypto}（依赖图的唯一入口），
 * 任何业务包都不 import {@code config}。数据源复用 {@link CredConfiguration} 的 {@code DataSource} Bean，
 * 密文 TypeHandler 复用 {@link CryptoConfiguration} 的实例 Bean（密钥缺失时启动即失败，R-03）。</p>
 */
@Configuration(proxyBeanMethods = false)
public class CredRepositoryConfiguration {

    /**
     * 8 表共享的 MyBatis 工厂：驼峰映射、{@code LocalCacheScope.STATEMENT}、密文 TypeHandler 实例、
     * 8 个注解式 Mapper 全部在此注册（装配单测以 {@code configuration.hasMapper} 断言）。
     */
    @Bean
    public SqlSessionFactory sqlSessionFactory(
            DataSource dataSource, EncryptedStringTypeHandler encryptedStringTypeHandler) {
        return new CredDaoSupport(encryptedStringTypeHandler).factory(dataSource);
    }

    @Bean
    public MerchantDao merchantDao(SqlSessionFactory sqlSessionFactory) {
        return new MerchantDao(sqlSessionFactory);
    }

    @Bean
    public MerchantArchiveDao merchantArchiveDao(SqlSessionFactory sqlSessionFactory) {
        return new MerchantArchiveDao(sqlSessionFactory);
    }

    @Bean
    public PriceListDao priceListDao(SqlSessionFactory sqlSessionFactory) {
        return new PriceListDao(sqlSessionFactory);
    }

    @Bean
    public CommitmentDao commitmentDao(SqlSessionFactory sqlSessionFactory) {
        return new CommitmentDao(sqlSessionFactory);
    }

    @Bean
    public PersonDao personDao(SqlSessionFactory sqlSessionFactory) {
        return new PersonDao(sqlSessionFactory);
    }

    @Bean
    public CertificateDao certificateDao(SqlSessionFactory sqlSessionFactory) {
        return new CertificateDao(sqlSessionFactory);
    }

    @Bean
    public CreditScoreDao creditScoreDao(SqlSessionFactory sqlSessionFactory) {
        return new CreditScoreDao(sqlSessionFactory);
    }

    @Bean
    public RedBlackDao redBlackDao(SqlSessionFactory sqlSessionFactory) {
        return new RedBlackDao(sqlSessionFactory);
    }
}