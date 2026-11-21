package com.msz.cred.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.infrastructure.crypto.AesGcmCipher;
import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.infrastructure.crypto.FixedKeyProvider;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Commitment;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.pojo.entity.PriceList;
import com.msz.cred.pojo.entity.RedBlack;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 1.5 / 1.6 的真实 MySQL 集成测试：8 张表每张至少一次 insert + select，
 * 并覆盖「入驻三表同时可见」与「建档两表同时可见」。
 *
 * <p><b>默认显式跳过（spec「测试 MUST NOT 依赖真实 MySQL 才能在无外部服务的环境通过，
 * 集成测试 MUST 显式跳过并说明原因」）</b>：需要本地 3307 端口的 {@code cred} 库
 * （{@code docker compose} 的 cred-mysql）。收口阶段由父 agent 启用执行：把类上的
 * {@link Disabled} 换成 {@code @EnabledIfEnvironmentVariable(named = "CRED_IT_MYSQL",
 * matches = "true")} 并以 {@code CRED_IT_MYSQL=true} 运行，或直接临时移除 {@link Disabled}。</p>
 *
 * <p>连接串可用系统属性覆盖：{@code -Dcred.it.url=... -Dcred.it.user=... -Dcred.it.password=...}。</p>
 */
@Disabled("需要真实 MySQL：本地 3307/cred，收口阶段由父 agent 执行")
class CredRepositoryMysqlTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 1, 1, 0, 0);

    @Test
    @DisplayName("8 表 insert + select：入驻三表、建档两表、价目版本、承诺、评分、榜单同时可见")
    void everyTableSupportsInsertAndSelect() throws SQLException {
        long base = System.currentTimeMillis() * 1000L;
        long merchantId = base + 1;
        long merchantAccountId = base + 2;
        long licenseId = base + 3;
        long personId = base + 4;
        long personAccountId = base + 5;
        long healthCertId = base + 6;
        long priceListId = base + 7;
        long redblackId = base + 8;

        DataSource dataSource = dataSource();
        SqlSessionFactoryHolder holder = new SqlSessionFactoryHolder(dataSource);

        try {
            // 入驻三表：merchant + merchant_archive + certificate 在一个 DAO 方法内一次 commit。
            holder.merchantDao.onboard(
                    merchant(merchantId, merchantAccountId),
                    archive(merchantId),
                    certificate(licenseId, "MERCHANT", merchantId, "LICENSE"));

            assertThat(holder.merchantDao.selectById(merchantId).getName()).isEqualTo("张记饭馆");
            assertThat(holder.merchantDao.selectByAccountId(merchantAccountId).getMerchantId())
                    .isEqualTo(merchantId);
            assertThat(holder.merchantDao.selectByLicenseNoHash("hmac-" + merchantId).getMerchantId())
                    .isEqualTo(merchantId);
            assertThat(holder.merchantArchiveDao.selectById(merchantId)).isNotNull();
            assertThat(holder.certificateDao.selectBySubject("MERCHANT", merchantId)).hasSize(1);

            // 建档两表：person + certificate。
            holder.personDao.onboard(person(personId, personAccountId),
                    List.of(certificate(healthCertId, "PERSON", personId, "HEALTH_CERT")));
            assertThat(holder.personDao.selectById(personId).getName()).isEqualTo("李华");
            assertThat(holder.certificateDao.selectBySubject("PERSON", personId)).hasSize(1);

            // 价目表：版本锁推进档案快照 + 插入新版本行。
            holder.priceListDao.publishVersion(priceList(priceListId, merchantId), 0);
            assertThat(holder.priceListDao.selectLatest(merchantId).getVersion()).isEqualTo(1);
            assertThat(holder.priceListDao.selectHistory(merchantId)).hasSize(1);

            // 承诺：首次标注 → 撤销留痕。
            holder.commitmentDao.save(commitment(merchantId, "COMMITTED", null), null);
            holder.commitmentDao.save(commitment(merchantId, "REVOKED", "商户停业"), "COMMITTED");
            assertThat(holder.commitmentDao.selectByMerchantId(merchantId).getStatus()).isEqualTo("REVOKED");

            // 信用分：幂等写入后可按联合主键查询。
            holder.creditScoreDao.saveScore(creditScore("MERCHANT", merchantId, 90), null);
            assertThat(holder.creditScoreDao.select("MERCHANT", merchantId).getScore())
                    .isEqualByComparingTo("90");

            // 红黑榜：刷新后可按榜类型查询。
            holder.redBlackDao.refresh(List.of(redBlack(redblackId, merchantId)), List.of());
            assertThat(holder.redBlackDao.selectPage("MERCHANT", "RED", "餐饮", 0, 10)).hasSize(1);
            assertThat(holder.redBlackDao.count("MERCHANT", "RED", "餐饮")).isEqualTo(1L);
        } finally {
            cleanup(dataSource, merchantId, personId, licenseId, healthCertId, priceListId, redblackId);
        }
    }

    // ------------------------------------------------------------------
    // 装配与样例数据
    // ------------------------------------------------------------------

    /** 真实 DataSource：默认本地 3307/cred，可用系统属性覆盖。 */
    private static DataSource dataSource() {
        DriverManagerDataSource dataSource = new DriverManagerDataSource();
        dataSource.setDriverClassName("com.mysql.cj.jdbc.Driver");
        dataSource.setUrl(System.getProperty("cred.it.url",
                "jdbc:mysql://127.0.0.1:3307/cred?useSSL=false&serverTimezone=UTC&characterEncoding=utf8"));
        dataSource.setUsername(System.getProperty("cred.it.user", "root"));
        dataSource.setPassword(System.getProperty("cred.it.password", ""));
        return dataSource;
    }

    private static Merchant merchant(long merchantId, long accountId) {
        Merchant merchant = new Merchant();
        merchant.setMerchantId(merchantId);
        merchant.setAccountId(accountId);
        merchant.setName("张记饭馆");
        merchant.setCategory("餐饮");
        merchant.setLicenseNo("91130100MA0A1B2C3D");
        merchant.setLicenseNoHash("hmac-" + merchantId);
        merchant.setLegalPerson("张三");
        merchant.setScope("餐饮服务");
        merchant.setContact("13800000000");
        merchant.setAuditStatus("PENDING");
        merchant.setCreatedAt(NOW);
        merchant.setUpdatedAt(NOW);
        return merchant;
    }

    private static MerchantArchive archive(long merchantId) {
        MerchantArchive archive = new MerchantArchive();
        archive.setMerchantId(merchantId);
        archive.setName("张记饭馆");
        archive.setCategory("餐饮");
        archive.setLicenseJson("{\"licenseNo\":\"91130100**********\",\"validTo\":\"2030-12-31\"}");
        archive.setPunishments("[]");
        archive.setInspections("[]");
        archive.setComplaintRate(new BigDecimal("0.01"));
        archive.setReviewRate(new BigDecimal("0.95"));
        archive.setCreditScore(new BigDecimal("0.00"));
        archive.setAnomalyTags("[]");
        archive.setPriceVersion(0);
        archive.setUpdatedAt(NOW);
        return archive;
    }

    private static Certificate certificate(long id, String subjectType, long subjectId, String certType) {
        Certificate certificate = new Certificate();
        certificate.setCertificateId(id);
        certificate.setSubjectType(subjectType);
        certificate.setSubjectId(subjectId);
        certificate.setCertType(certType);
        certificate.setCertName("证照-" + id);
        certificate.setFileUrl("oss/cert-" + id);
        certificate.setOcrResult("{}");
        certificate.setAuditStatus("PENDING");
        certificate.setCertStatus("VALID");
        certificate.setValidTo(LocalDate.of(2030, 12, 31));
        certificate.setCreatedAt(NOW);
        certificate.setUpdatedAt(NOW);
        return certificate;
    }

    private static Person person(long personId, long accountId) {
        Person person = new Person();
        person.setPersonId(personId);
        person.setAccountId(accountId);
        person.setName("李华");
        person.setIdNo("130100199001010000");
        person.setOccupation("厨师");
        person.setAuditStatus("PENDING");
        person.setCreatedAt(NOW);
        person.setUpdatedAt(NOW);
        return person;
    }

    private static PriceList priceList(long priceListId, long merchantId) {
        PriceList priceList = new PriceList();
        priceList.setPriceListId(priceListId);
        priceList.setMerchantId(merchantId);
        priceList.setVersion(1);
        priceList.setItems("[{\"name\":\"洗剪吹\",\"price\":30.00}]");
        priceList.setStatus("PUBLISHED");
        priceList.setUpdatedBy(merchantId);
        priceList.setCreatedAt(NOW);
        priceList.setUpdatedAt(NOW);
        return priceList;
    }

    private static Commitment commitment(long merchantId, String status, String reason) {
        Commitment commitment = new Commitment();
        commitment.setMerchantId(merchantId);
        commitment.setCommitType("未成年人禁入");
        commitment.setStatus(status);
        commitment.setReason(reason);
        commitment.setCommittedAt(NOW);
        commitment.setUpdatedAt(NOW);
        return commitment;
    }

    private static CreditScore creditScore(String subjectType, long subjectId, int value) {
        CreditScore score = new CreditScore();
        score.setSubjectType(subjectType);
        score.setSubjectId(subjectId);
        score.setScore(new BigDecimal(value));
        score.setDims("[{\"name\":\"基础合规\",\"weight\":0.6,\"score\":" + value + "},"
                + "{\"name\":\"经营行为\",\"weight\":0.4,\"score\":" + value + "}]");
        score.setDeductions("[]");
        score.setVersion(0);
        score.setUpdatedSource("AICORE");
        score.setUpdatedAt(NOW);
        return score;
    }

    private static RedBlack redBlack(long redblackId, long merchantId) {
        RedBlack redBlack = new RedBlack();
        redBlack.setRedblackId(redblackId);
        redBlack.setSubjectType("MERCHANT");
        redBlack.setSubjectId(merchantId);
        redBlack.setName("张*饭馆");
        redBlack.setListType("RED");
        redBlack.setScore(new BigDecimal("90"));
        redBlack.setReason("信用分≥85 入红榜");
        redBlack.setCategory("餐饮");
        redBlack.setEffectiveAt(NOW);
        redBlack.setUpdatedAt(NOW);
        return redBlack;
    }

    // ------------------------------------------------------------------
    // 清理（按外键逆序；集成测试自建自清，可重复执行）
    // ------------------------------------------------------------------

    private static void cleanup(DataSource dataSource, long merchantId, long personId, long... certIds)
            throws SQLException {
        // certIds: licenseId, healthCertId, priceListId, redblackId（按调用处顺序）
        long licenseId = certIds[0];
        long healthCertId = certIds[1];
        long priceListId = certIds[2];
        long redblackId = certIds[3];
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(true);
            for (String sql : List.of(
                    "DELETE FROM redblack WHERE redblack_id = ?",
                    "DELETE FROM credit_score WHERE subject_type = ? AND subject_id = ?",
                    "DELETE FROM certificate WHERE certificate_id IN (?, ?)",
                    "DELETE FROM commitment WHERE merchant_id = ?",
                    "DELETE FROM price_list WHERE price_list_id = ?",
                    "DELETE FROM merchant_archive WHERE merchant_id = ?",
                    "DELETE FROM merchant WHERE merchant_id = ?",
                    "DELETE FROM person WHERE person_id = ?")) {
                try (PreparedStatement statement = connection.prepareStatement(sql)) {
                    bind(statement, sql, merchantId, personId, licenseId, healthCertId,
                            priceListId, redblackId);
                    statement.executeUpdate();
                }
            }
        }
    }

    private static void bind(PreparedStatement statement, String sql, long merchantId, long personId,
                             long licenseId, long healthCertId, long priceListId, long redblackId)
            throws SQLException {
        if (sql.contains("redblack_id")) {
            statement.setLong(1, redblackId);
        } else if (sql.contains("credit_score")) {
            statement.setString(1, "MERCHANT");
            statement.setLong(2, merchantId);
        } else if (sql.contains("certificate_id")) {
            statement.setLong(1, licenseId);
            statement.setLong(2, healthCertId);
        } else if (sql.contains("commitment")) {
            statement.setLong(1, merchantId);
        } else if (sql.contains("price_list")) {
            statement.setLong(1, priceListId);
        } else if (sql.contains("merchant_archive")) {
            statement.setLong(1, merchantId);
        } else if (sql.contains("merchant WHERE")) {
            statement.setLong(1, merchantId);
        } else if (sql.contains("person")) {
            statement.setLong(1, personId);
        }
    }

    /** 持有一次装配产出的 DAO 集合（避免每个用例重复拼工厂）。 */
    private static final class SqlSessionFactoryHolder {

        private final MerchantDao merchantDao;
        private final MerchantArchiveDao merchantArchiveDao;
        private final PriceListDao priceListDao;
        private final CommitmentDao commitmentDao;
        private final PersonDao personDao;
        private final CertificateDao certificateDao;
        private final CreditScoreDao creditScoreDao;
        private final RedBlackDao redBlackDao;

        SqlSessionFactoryHolder(DataSource dataSource) {
            byte[] keyBytes = new byte[32];
            Arrays.fill(keyBytes, (byte) 7);
            SecretKey key = new SecretKeySpec(keyBytes, "AES");
            EncryptedStringTypeHandler handler = new EncryptedStringTypeHandler(
                    new AesGcmCipher(new FixedKeyProvider("k1", Map.of("k1", key))));
            var factory = new CredDaoSupport(handler).factory(dataSource);
            merchantDao = new MerchantDao(factory);
            merchantArchiveDao = new MerchantArchiveDao(factory);
            priceListDao = new PriceListDao(factory);
            commitmentDao = new CommitmentDao(factory);
            personDao = new PersonDao(factory);
            certificateDao = new CertificateDao(factory);
            creditScoreDao = new CreditScoreDao(factory);
            redBlackDao = new RedBlackDao(factory);
        }
    }
}