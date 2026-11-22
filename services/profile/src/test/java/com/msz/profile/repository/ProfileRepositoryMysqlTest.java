package com.msz.profile.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.profile.infrastructure.crypto.AesGcmCipher;
import com.msz.profile.infrastructure.crypto.EncryptedStringTypeHandler;
import com.msz.profile.infrastructure.crypto.FixedKeyProvider;
import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.entity.ProfileAuth;
import java.io.IOException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * 任务 2.1~2.3 的真实 MySQL 集成测试：3 张表每张至少一次 insert + select，并验证
 * {@code tags}/{@code sources} 落库为 JSON 字符串密文、解回明文，授权（账户 × 数据源）幂等复用，
 * 审计分页倒序与只增语义。
 *
 * <p><b>默认跳过</b>（与 CRED 同口径）：需要本地 3307 端口的 {@code profile} 库（docker compose 的
 * profile-mysql，已由 Flyway 执行过 {@code V1__profile_schema.sql}）。设 {@code PROFILE_IT_MYSQL=true}
 * 启用；连接串可用系统属性覆盖：{@code -Dprofile.it.url=... -Dprofile.it.user=... -Dprofile.it.password=...}。
 * 本用例自建数据、自清理，可重复执行。</p>
 */
@EnabledIfEnvironmentVariable(named = "PROFILE_IT_MYSQL", matches = "true")
class ProfileRepositoryMysqlTest {

    private static final String TAGS_JSON = "[{\"dim\":\"AGE_BAND\",\"value\":\"25-34\",\"weight\":0.6}]";
    private static final String SOURCES_JSON = "[{\"source\":\"BEHAVIOR\",\"authorized\":true}]";
    private static final byte[] KEY = filled((byte) 9, 32);

    @Test
    @DisplayName("3 表 insert + select：tags/sources 落库为密文、解回明文，授权幂等复用，审计倒序分页")
    void everyTableSupportsInsertAndSelect() throws SQLException, IOException {
        long base = System.currentTimeMillis();
        long accountId = base * 1000L;

        DataSource dataSource = dataSource();
        Fixture fixture = new Fixture(dataSource);
        try {
            // profile：建档（状态/时间走库默认）→ 回读解密
            Profile profile = new Profile();
            profile.setAccountId(accountId);
            profile.setTags(TAGS_JSON);
            profile.setSources(SOURCES_JSON);
            profile.setInterests("[\"咖啡\",\"徒步\"]");
            assertThat(fixture.profileDao.insert(profile)).isEqualTo(1);
            fixture.profileDao.insert(profile);
            assertThat(fixture.countRows("profile", accountId))
                    .as("1:1 账户重复建档必须幂等：不新增第二行、不抛唯一键异常")
                    .isEqualTo(1);

            Profile stored = fixture.profileDao.selectByAccountId(accountId);
            assertThat(stored).isNotNull();
            assertThat(stored.getTags()).isEqualTo(TAGS_JSON);
            assertThat(stored.getSources()).isEqualTo(SOURCES_JSON);
            // interests 是明文 JSON 列，MySQL 会规范化输出（如 ["咖啡", "徒步"] 带空格），
            // 因此按 JSON 解析后比元素，不做逐字字符串比较
            JsonNode interests = new ObjectMapper().readTree(stored.getInterests());
            assertThat(interests).hasSize(2);
            assertThat(interests.get(0).asText()).isEqualTo("咖啡");
            assertThat(interests.get(1).asText()).isEqualTo("徒步");
            assertThat(stored.getAuthStatus()).isEqualTo("ENABLED");
            assertThat(stored.getStatus()).isEqualTo("ACTIVE");
            assertThat(stored.getCreatedAt()).isNotNull();

            // 直读列：tags 以 JSON 字符串承载密文（首尾双引号 + keyId:iv:ct），不含明文
            String rawTags = fixture.rawColumn(accountId, "tags");
            String ciphertext = rawTags.length() >= 2 && rawTags.charAt(0) == '"'
                    && rawTags.charAt(rawTags.length() - 1) == '"'
                    ? rawTags.substring(1, rawTags.length() - 1) : rawTags;
            assertThat(ciphertext).startsWith("k1:").doesNotContain("AGE_BAND");
            assertThat(fixture.cipher.decrypt(ciphertext)).isEqualTo(TAGS_JSON);

            // profile：主动完善 / 授权状态 / 来源快照 / 软删
            LocalDateTime now = LocalDateTime.now().withNano(123_000_000);
            stored.setOccupation("产品经理");
            stored.setCity("上海");
            assertThat(fixture.profileDao.updateProfile(stored)).isEqualTo(1);
            assertThat(fixture.profileDao.updateSources(accountId, "[]", now)).isEqualTo(1);
            assertThat(fixture.profileDao.updateAuthStatus(accountId, "DISABLED", now)).isEqualTo(1);
            Profile updated = fixture.profileDao.selectByAccountId(accountId);
            assertThat(updated.getOccupation()).isEqualTo("产品经理");
            assertThat(updated.getCity()).isEqualTo("上海");
            assertThat(updated.getSources()).isEqualTo("[]");
            assertThat(updated.getAuthStatus()).isEqualTo("DISABLED");

            // profile_auth：首次插入 → 重复插入 0 行（幂等复用）→ 切授权
            ProfileAuth auth = new ProfileAuth();
            auth.setAuthId(base + 1);
            auth.setAccountId(accountId);
            auth.setSourceType("BEHAVIOR");
            auth.setAuthorized(true);
            assertThat(fixture.authDao.insert(auth)).isEqualTo(1);
            fixture.authDao.insert(auth);
            assertThat(fixture.countRows("profile_auth", accountId))
                    .as("uk_account_source 命中时不得新增第二行")
                    .isEqualTo(1);
            assertThat(fixture.authDao.selectByAccountAndSource(accountId, "BEHAVIOR").isAuthorized()).isTrue();
            assertThat(fixture.authDao.updateAuthorization(accountId, "BEHAVIOR", false, now, now))
                    .isEqualTo(1);
            ProfileAuth revoked = fixture.authDao.selectByAccountAndSource(accountId, "BEHAVIOR");
            assertThat(revoked.isAuthorized()).isFalse();
            assertThat(revoked.getRevokedAt()).isNotNull();
            assertThat(fixture.authDao.selectByAccountId(accountId)).hasSize(1);

            // profile_audit：只增不改，created_at 倒序分页
            fixture.auditDao.insert(audit(base + 10, accountId, "VIEW", now.minusSeconds(1)));
            fixture.auditDao.insert(audit(base + 11, accountId, "OPT_OUT", now));
            List<ProfileAudit> page = fixture.auditDao.selectPage(accountId, 0, 10);
            assertThat(page).hasSize(2);
            assertThat(page.get(0).getAction()).as("created_at 倒序").isEqualTo("OPT_OUT");
            assertThat(page.get(1).getAction()).isEqualTo("VIEW");
            assertThat(fixture.auditDao.countByAccountId(accountId)).isEqualTo(2);

            // 软删：status=DELETED + deleted_at + cleanup_deadline（30 天）
            LocalDateTime deletedAt = now;
            LocalDateTime cleanupDeadline = deletedAt.plusDays(30);
            assertThat(fixture.profileDao.softDelete(accountId, deletedAt, cleanupDeadline, deletedAt))
                    .isEqualTo(1);
            Profile deleted = fixture.profileDao.selectByAccountId(accountId);
            assertThat(deleted.getStatus()).isEqualTo("DELETED");
            assertThat(deleted.getDeletedAt()).isNotNull();
            assertThat(deleted.getCleanupDeadline()).isNotNull();
        } finally {
            fixture.cleanup(accountId);
        }
    }

    private static ProfileAudit audit(long auditId, long accountId, String action, LocalDateTime at) {
        ProfileAudit audit = new ProfileAudit();
        audit.setAuditId(auditId);
        audit.setAccountId(accountId);
        audit.setAction(action);
        audit.setDetail("集成测试 " + action);
        audit.setCreatedAt(at);
        return audit;
    }

    /** 真实 DataSource：默认本地 3307/profile，可用系统属性覆盖。 */
    private static DataSource dataSource() {
        DriverManagerDataSource dataSource = new DriverManagerDataSource();
        dataSource.setDriverClassName("com.mysql.cj.jdbc.Driver");
        dataSource.setUrl(System.getProperty("profile.it.url",
                "jdbc:mysql://127.0.0.1:3307/profile?useSSL=false&serverTimezone=UTC&characterEncoding=utf8"));
        dataSource.setUsername(System.getProperty("profile.it.user", "root"));
        dataSource.setPassword(System.getProperty("profile.it.password", ""));
        return dataSource;
    }

    private static byte[] filled(byte seed, int length) {
        byte[] bytes = new byte[length];
        Arrays.fill(bytes, seed);
        return bytes;
    }

    /** 一次装配的 DAO 集合 + 直连 SQL（原始列断言/清理不经应用层映射）。 */
    private static final class Fixture {

        private final DataSource dataSource;
        private final AesGcmCipher cipher;
        private final ProfileDao profileDao;
        private final ProfileAuthDao authDao;
        private final ProfileAuditDao auditDao;

        Fixture(DataSource dataSource) {
            this.dataSource = dataSource;
            SecretKey key = new SecretKeySpec(KEY, "AES");
            this.cipher = new AesGcmCipher(new FixedKeyProvider("k1", Map.of("k1", key)));
            var factory = new ProfileDaoSupport(new EncryptedStringTypeHandler(cipher, true))
                    .factory(dataSource);
            this.profileDao = new ProfileDao(factory);
            this.authDao = new ProfileAuthDao(factory);
            this.auditDao = new ProfileAuditDao(factory);
        }

        String rawColumn(long accountId, String column) throws SQLException {
            try (Connection connection = dataSource.getConnection();
                 PreparedStatement statement = connection.prepareStatement(
                         "SELECT " + column + " FROM profile WHERE account_id = ?")) {
                statement.setLong(1, accountId);
                try (ResultSet resultSet = statement.executeQuery()) {
                    assertThat(resultSet.next()).isTrue();
                    return resultSet.getString(1);
                }
            }
        }

        long countRows(String table, long accountId) throws SQLException {
            try (Connection connection = dataSource.getConnection();
                 PreparedStatement statement = connection.prepareStatement(
                         "SELECT COUNT(*) FROM " + table + " WHERE account_id = ?")) {
                statement.setLong(1, accountId);
                try (ResultSet resultSet = statement.executeQuery()) {
                    assertThat(resultSet.next()).isTrue();
                    return resultSet.getLong(1);
                }
            }
        }

        void cleanup(long accountId) throws SQLException {
            try (Connection connection = dataSource.getConnection()) {
                connection.setAutoCommit(true);
                for (String table : List.of("profile_audit", "profile_auth", "profile")) {
                    try (PreparedStatement statement = connection.prepareStatement(
                            "DELETE FROM " + table + " WHERE account_id = ?")) {
                        statement.setLong(1, accountId);
                        statement.executeUpdate();
                    }
                }
            }
        }
    }
}