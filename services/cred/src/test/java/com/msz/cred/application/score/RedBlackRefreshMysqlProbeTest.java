package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.idgen.IdGenerator;
import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.infrastructure.crypto.AesGcmCipher;
import com.msz.cred.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.cred.infrastructure.crypto.FixedKeyProvider;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.CredDaoSupport;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import com.msz.cred.repository.RedBlackDao;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 5.4 的真实 MySQL 探针：**手动调用一次** {@link RedBlackRefreshService#refresh()} 后，
 * 用 {@code SELECT} 验证「90 → RED、55 → BLACK、70 → 落榜」与「重复刷新行数不增」。
 *
 * <p><b>为什么不是 HTTP 冒烟</b>：design D8 明确不新增契约外的手动刷新端点，刷新只由
 * {@code @Scheduled}（每日 02:00 Asia/Shanghai）触发；因此「手动调用一次」只能在进程内直接调用用例
 * （本探针），收口阶段由父 agent 执行。</p>
 *
 * <p><b>默认跳过（spec「集成测试 MUST 显式跳过并说明原因」）</b>：需要本地 3307 端口的 {@code cred} 库
 * （{@code docker compose} 的 cred-mysql，已执行过 {@code V1__cred_schema.sql}）。收口时把 {@link Disabled}
 * 换成 {@code @EnabledIfEnvironmentVariable(named = "CRED_IT_MYSQL", matches = "true")}（或临时移除）并以
 * {@code CRED_IT_MYSQL=true} 运行。连接串可用 {@code -Dcred.it.url/user/password} 覆盖。
 * 本探针自建数据、自清理，可重复执行。</p>
 */
@Disabled("需要真实 MySQL：本地 3307/cred，收口阶段由父 agent 执行（design D8 无手动刷新端点）")
class RedBlackRefreshMysqlProbeTest {

    @Test
    @DisplayName("手动刷新一次后 SELECT：90→RED、55→BLACK、70→落榜；再刷一次行数不增")
    void refreshWritesThresholdConsistentRows() throws SQLException {
        long base = System.currentTimeMillis();
        long redSubject = base + 1;
        long blackSubject = base + 2;
        long fallenSubject = base + 3;

        Fixture fixture = new Fixture(dataSource());
        try {
            // 三个主体：90（应红榜）、55（应黑榜）、70（应落榜，先塞一条旧榜单行）。
            fixture.insertScore("MERCHANT", redSubject, "90.00");
            fixture.insertScore("MERCHANT", blackSubject, "55.00");
            fixture.insertScore("MERCHANT", fallenSubject, "70.00");
            fixture.insertRedBlack(fallenSubject, "RED", "90.00");

            int upserted = fixture.refreshService.refresh();

            assertThat(upserted).isEqualTo(2);
            ScoreRow red = fixture.selectRedBlack(redSubject);
            assertThat(red).isNotNull();
            assertThat(red.listType()).isEqualTo("RED");
            assertThat(red.score()).isEqualByComparingTo("90");
            assertThat(red.reason()).isEqualTo("信用分≥85 入红榜");
            assertThat(red.name()).isEqualTo(MaskingPolicy.maskName(Long.toString(redSubject)));

            ScoreRow black = fixture.selectRedBlack(blackSubject);
            assertThat(black).isNotNull();
            assertThat(black.listType()).isEqualTo("BLACK");
            assertThat(black.score()).isEqualByComparingTo("55");
            assertThat(black.reason()).isEqualTo("信用分<60 入黑榜");

            assertThat(fixture.selectRedBlack(fallenSubject))
                    .as("70 分主体应落榜（榜单行被删除）")
                    .isNull();

            // 重复刷新：行数不增、同主体至多 1 行（uk(subject_type, subject_id) 幂等覆盖）。
            fixture.refreshService.refresh();
            assertThat(fixture.countRedBlack(redSubject, blackSubject, fallenSubject)).isEqualTo(2);
            assertThat(fixture.countRedBlack(redSubject)).isEqualTo(1);
        } finally {
            fixture.cleanup(redSubject, blackSubject, fallenSubject);
        }
    }

    private static DataSource dataSource() {
        DriverManagerDataSource dataSource = new DriverManagerDataSource();
        dataSource.setDriverClassName("com.mysql.cj.jdbc.Driver");
        dataSource.setUrl(System.getProperty("cred.it.url",
                "jdbc:mysql://127.0.0.1:3307/cred?useSSL=false&serverTimezone=UTC&characterEncoding=utf8"));
        dataSource.setUsername(System.getProperty("cred.it.user", "root"));
        dataSource.setPassword(System.getProperty("cred.it.password", ""));
        return dataSource;
    }

    /** 榜单行投影（只取本次验证需要的列）。 */
    private record ScoreRow(String name, String listType, BigDecimal score, String reason) {
    }

    /** 一次装配的 DAO 集合 + 探针用直连 SQL（断言走 SELECT，不经应用层缓存/映射）。 */
    private static final class Fixture {

        private final DataSource dataSource;
        private final RedBlackRefreshService refreshService;

        Fixture(DataSource dataSource) {
            this.dataSource = dataSource;
            byte[] keyBytes = new byte[32];
            Arrays.fill(keyBytes, (byte) 7);
            SecretKey key = new SecretKeySpec(keyBytes, "AES");
            EncryptedStringTypeHandler handler = new EncryptedStringTypeHandler(
                    new AesGcmCipher(new FixedKeyProvider("k1", Map.of("k1", key))));
            var factory = new CredDaoSupport(handler).factory(dataSource);
            CreditScoreDao creditScoreDao = new CreditScoreDao(factory);
            RedBlackDao redBlackDao = new RedBlackDao(factory);
            this.refreshService = new RedBlackRefreshService(
                    creditScoreDao, redBlackDao, new MerchantDao(factory), new PersonDao(factory),
                    new SequentialIdGenerator());
        }

        /** 直连插入 {@code credit_score} 行（探针不依赖评分事件接口）。 */
        void insertScore(String subjectType, long subjectId, String score) throws SQLException {
            String dims = "[{\"name\":\"基础合规\",\"weight\":0.6,\"score\":" + score + "},"
                    + "{\"name\":\"经营行为\",\"weight\":0.4,\"score\":" + score + "}]";
            try (Connection connection = dataSource.getConnection();
                 PreparedStatement statement = connection.prepareStatement(
                         "INSERT INTO credit_score (subject_type, subject_id, score, dims, deductions, "
                                 + "trusted, version, updated_source, updated_at) "
                                 + "VALUES (?, ?, ?, ?, '[]', 0, 0, 'PROBE', NOW(3))")) {
                statement.setString(1, subjectType);
                statement.setLong(2, subjectId);
                statement.setBigDecimal(3, new BigDecimal(score));
                statement.setString(4, dims);
                statement.executeUpdate();
            }
        }

        /** 直连插入一条旧榜单行（用于验证「70 → 落榜」的删除分支）。 */
        void insertRedBlack(long subjectId, String listType, String score) throws SQLException {
            try (Connection connection = dataSource.getConnection();
                 PreparedStatement statement = connection.prepareStatement(
                         "INSERT INTO redblack (redblack_id, subject_type, subject_id, name, list_type, "
                                 + "score, reason, category, effective_at, updated_at) "
                                 + "VALUES (?, 'MERCHANT', ?, '1***3', ?, ?, '旧原因', NULL, NOW(3), NOW(3))")) {
                statement.setLong(1, subjectId + 1000);
                statement.setLong(2, subjectId);
                statement.setString(3, listType);
                statement.setBigDecimal(4, new BigDecimal(score));
                statement.executeUpdate();
            }
        }

        /** 按主体 SELECT 榜单行（无行返回 null）。 */
        ScoreRow selectRedBlack(long subjectId) throws SQLException {
            try (Connection connection = dataSource.getConnection();
                 PreparedStatement statement = connection.prepareStatement(
                         "SELECT name, list_type, score, reason FROM redblack "
                                 + "WHERE subject_type = 'MERCHANT' AND subject_id = ?")) {
                statement.setLong(1, subjectId);
                try (ResultSet resultSet = statement.executeQuery()) {
                    if (!resultSet.next()) {
                        return null;
                    }
                    return new ScoreRow(resultSet.getString("name"), resultSet.getString("list_type"),
                            resultSet.getBigDecimal("score"), resultSet.getString("reason"));
                }
            }
        }

        /** 给定主体的榜单行数合计（用于「重复刷新行数不增」）。 */
        long countRedBlack(long... subjectIds) throws SQLException {
            long count = 0;
            for (long subjectId : subjectIds) {
                if (selectRedBlack(subjectId) != null) {
                    count++;
                }
            }
            return count;
        }

        void cleanup(long... subjectIds) throws SQLException {
            try (Connection connection = dataSource.getConnection()) {
                connection.setAutoCommit(true);
                for (long subjectId : subjectIds) {
                    try (PreparedStatement statement = connection.prepareStatement(
                            "DELETE FROM redblack WHERE subject_type = 'MERCHANT' AND subject_id = ?")) {
                        statement.setLong(1, subjectId);
                        statement.executeUpdate();
                    }
                    try (PreparedStatement statement = connection.prepareStatement(
                            "DELETE FROM credit_score WHERE subject_type = 'MERCHANT' AND subject_id = ?")) {
                        statement.setLong(1, subjectId);
                        statement.executeUpdate();
                    }
                }
            }
        }
    }

    /** 探针用发号器：自增即可（榜单主键只需唯一）。 */
    private static final class SequentialIdGenerator implements IdGenerator {

        private final AtomicLong next = new AtomicLong(System.currentTimeMillis() * 1000L);

        @Override
        public long nextId() {
            return next.incrementAndGet();
        }

        @Override
        public long nextId(String bizTag) {
            return nextId();
        }

        @Override
        public String mode() {
            return "probe";
        }
    }
}