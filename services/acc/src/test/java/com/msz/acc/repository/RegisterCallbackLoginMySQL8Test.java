package com.msz.acc.repository;

import com.msz.acc.application.SessionFlow;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.pojo.bo.CallbackResult;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.testsupport.RealnameJourney;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * D12 外部测试库（MySQL 8）冒烟：Fluent 迁移 V4 + 真实旅程（注册 → 签名回调 → 同手机号登录）。
 *
 * <p>默认跳过，仅当显式提供 {@code -Dacc.test.mysql.url} 时运行（凭据经 {@code -Dacc.test.mysql.user}
 * / {@code -Dacc.test.mysql.password} 传入，不落仓库）：</p>
 * <pre>
 * mvn -q -pl services/acc -am test -Dtest=RegisterCallbackLoginMySQL8Test \
 *   -Dacc.test.mysql.url=jdbc:mariadb://127.0.0.1:3307/acc \
 *   -Dacc.test.mysql.user=root -Dacc.test.mysql.password=...
 * </pre>
 *
 * <p>用固定测试手机号，开跑前按指纹清理历史行；跑完保留数据供外部
 * {@code SELECT mobile_hash FROM acc.realname_record / acc.account} 核验。</p>
 */
@EnabledIfSystemProperty(named = "acc.test.mysql.url", matches = ".+")
class RegisterCallbackLoginMySQL8Test {

    private static final String MOBILE = "13900000912";
    private static final String OPEN_ID = "openid-g9-mysql8-1";
    private static final String NAME = "张三";
    private static final String ID_NO = "110101199001011234";

    @Test
    @DisplayName("MySQL 8 测试库：迁移至 V4 后注册 → 回调 → 同手机号登录成功")
    void v4MigrationAndJourneyOnMySQL8() throws Exception {
        String url = System.getProperty("acc.test.mysql.url");
        String user = System.getProperty("acc.test.mysql.user", "root");
        String password = System.getProperty("acc.test.mysql.password", "");
        DataSource dataSource = new UnpooledDataSource("org.mariadb.jdbc.Driver", url, user, password);

        Flyway flyway = Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                // 本机共享测试库可能由其它组以直接 DDL 建到 V3（无 flyway_schema_history）：
                // 以 V3 为基线后只执行 V4，不重放 V1~V3、不破坏既有数据。
                .baselineOnMigrate(true).baselineVersion("3").load();
        flyway.migrate();
        assertThat(flyway.info().current().getVersion().getVersion())
                .as("外部测试库必须已应用到 V4")
                .isEqualTo("4");

        String mobileHash = new HmacFingerprint(RealnameJourney.FINGERPRINT_SECRET).hmacSha256Hex(MOBILE);
        deleteJourneyRows(url, user, password, mobileHash);

        SqlSessionFactory factory = new DaoSupport().factory(dataSource);
        try (RealnameJourney journey = new RealnameJourney(factory)) {
            CallbackResult callback = journey.callback(
                    journey.register(MOBILE).bizId(), OPEN_ID, NAME, ID_NO);
            assertThat(callback.status()).isEqualTo("REALNAMED");

            AccountEntity account = journey.accountByMobile(MOBILE);
            assertThat(account).isNotNull();
            assertThat(account.getAccountId()).isEqualTo(callback.accountId());
            assertThat(account.getMobileHash()).isEqualTo(mobileHash);
            assertThat(account.getMobile()).isEmpty();

            SessionFlow.LoginOutcome login = journey.login(MOBILE);
            assertThat(login.accountId()).isEqualTo(callback.accountId());
            assertThat(login.accessToken()).isNotBlank();

            System.out.println("G9_MYSQL8 mobile=" + MOBILE + " mobileHash=" + mobileHash
                    + " accountId=" + callback.accountId() + " bizId=" + callback.bizId());
        }
    }

    /** 按固定测试手机号指纹清理上次运行留下的两表行（root 连接；acc_app 无 DELETE 权限）。 */
    private static void deleteJourneyRows(String url, String user, String password, String mobileHash)
            throws Exception {
        try (Connection c = DriverManager.getConnection(url, user, password)) {
            try (PreparedStatement ps = c.prepareStatement(
                    "DELETE FROM realname_record WHERE mobile_hash = ?")) {
                ps.setString(1, mobileHash);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = c.prepareStatement(
                    "DELETE FROM account WHERE mobile_hash = ?")) {
                ps.setString(1, mobileHash);
                ps.executeUpdate();
            }
        }
    }
}