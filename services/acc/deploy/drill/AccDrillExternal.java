package drill;

import com.msz.acc.AccApplication;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.config.AccProperties;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.DaoSupport;
import org.apache.ibatis.session.SqlSession;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * ACC 联调桩（外部库变体）：与 {@link AccDrill} 行为一致，但数据库改用已经运行中的
 * docker MariaDB（127.0.0.1:3307，root 空密码），绕开 mariaDB4j 内嵌库在 Windows 上
 * "Cannot write to mysqld's stdin" 的兼容问题。Redis 同样复用 127.0.0.1:6379。
 */
public final class AccDrillExternal {

    private static final long FIXTURE_ACCOUNT_ID = 1001L;
    private static final String FIXTURE_MOBILE = "13800138000";
    private static final String DB_URL = "jdbc:mariadb://127.0.0.1:3307/acc";

    private AccDrillExternal() {
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 0 && "token".equals(args[0])) {
            System.out.println(mintToken(args));
            return;
        }
        prepareExternalDb();

        SpringApplication app = new SpringApplication(AccApplication.class);
        Map<String, Object> defaults = new LinkedHashMap<>();
        defaults.put("server.port", "8080");
        defaults.put("acc.db-url", System.getProperty("drill.db.url", DB_URL));
        defaults.put("acc.db-user", "root");
        defaults.put("acc.db-password", "");
        defaults.put("acc.session.store", "redis");
        defaults.put("acc.redis.host", "127.0.0.1");
        defaults.put("acc.redis.port", "6379");
        defaults.put("acc.captcha.test-mode", "true");
        app.setDefaultProperties(defaults);
        ConfigurableApplicationContext context = app.run(args);
        seedFixture(context);
        System.out.println("[drill-ext] ACC 已就绪: http://127.0.0.1:"
                + context.getEnvironment().getProperty("local.server.port", "8080")
                + "（DB=" + defaults.get("acc.db-url") + "，Redis 127.0.0.1:6379，captcha test-mode=true）");
    }

    private static void prepareExternalDb() throws Exception {
        try (Connection c = DriverManager.getConnection("jdbc:mariadb://127.0.0.1:3307/mysql", "root", "");
             Statement s = c.createStatement()) {
            s.executeUpdate("DROP DATABASE IF EXISTS acc");
            s.executeUpdate("CREATE DATABASE acc DEFAULT CHARACTER SET utf8mb4");
        }
        System.out.println("[drill-ext] 外部 MariaDB 库 acc 已重建（127.0.0.1:3307）");
    }

    private static void seedFixture(ConfigurableApplicationContext context) {
        HmacFingerprint fingerprint = context.getBean(HmacFingerprint.class);
        DataSource dataSource = context.getBean(DataSource.class);
        try (SqlSession session = new DaoSupport().factory(dataSource).openSession(true)) {
            AccountEntity account = new AccountEntity();
            account.setAccountId(FIXTURE_ACCOUNT_ID);
            account.setMobile(FIXTURE_MOBILE);
            account.setRole("CONSUMER");
            account.setRealNameStatus("REALNAMED");
            account.setWalletStatus("ACTIVE");
            account.setRealName("张三丰");
            account.setIdNo("130101199001011234");
            account.setMobileHash(fingerprint.hmacSha256Hex(FIXTURE_MOBILE));
            account.setCreatedAt(Instant.parse("2026-01-01T00:00:00Z"));
            session.getMapper(AccountMapper.class).insert(account);
        }
        System.out.println("[drill-ext] 夹具账户已灌入: account_id=" + FIXTURE_ACCOUNT_ID
                + " mobile=" + FIXTURE_MOBILE);
    }

    private static String mintToken(String[] args) {
        String sub = args.length > 1 ? args[1] : String.valueOf(FIXTURE_ACCOUNT_ID);
        String role = args.length > 2 ? args[2] : "CONSUMER";
        String fixtureSecret = args.length > 3 ? args[3] : new AccProperties().getJwtSecret();
        String jti = args.length > 4 ? args[4] : "drill-jti-" + sub;
        long ttlSeconds = args.length > 5 ? Long.parseLong(args[5]) : 900;

        Map<String, Object> claims = new LinkedHashMap<>();
        if (!"-".equals(sub)) {
            claims.put("sub", sub);
        }
        claims.put("role", role);
        claims.put("mfa", true);
        claims.put("jti", jti);
        return new JwtCodec().sign(claims, fixtureSecret, ttlSeconds);
    }
}
