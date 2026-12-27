package com.msz.acc.config;

import com.msz.acc.application.AccWarmup;
import com.msz.acc.application.BindFlow;
import com.msz.acc.application.CloseFlow;
import com.msz.acc.application.FundsAuditService;
import com.msz.acc.application.InlineReconcileExecutor;
import com.msz.acc.application.RecordFlowService;
import com.msz.acc.application.ReconcileFlow;
import com.msz.acc.application.RealnameCallbackFlow;
import com.msz.acc.application.RegisterFlow;
import com.msz.acc.application.SessionFlow;
import com.msz.acc.application.WalletFlowQueryService;
import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.port.ChannelStatementSource;
import com.msz.acc.application.port.FlowStatementReader;
import com.msz.acc.application.port.PaymentChannelPort;
import com.msz.acc.application.port.RealnameChannelPort;
import com.msz.acc.application.port.ReconcileExecutor;
import com.msz.acc.application.port.SessionStore;
import com.msz.acc.application.port.SignatureVerifier;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.controller.AuthController;
import com.msz.acc.controller.SessionCookie;
import com.msz.acc.controller.support.SessionViewAssembler;
import com.msz.acc.domain.service.AmountPolicy;
import com.msz.acc.domain.service.MaskingPolicy;
import com.msz.acc.domain.service.ReconcileDecision;
import com.msz.acc.domain.service.RealnameStatusMachine;
import com.msz.acc.domain.service.ShardingRouter;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.infrastructure.auth.OriginValidator;
import com.msz.acc.infrastructure.auth.TrustedHeaderAuthFilter;
import com.msz.acc.infrastructure.auth.session.AccessTokenIssuer;
import com.msz.acc.infrastructure.auth.session.InMemorySessionStore;
import com.msz.acc.infrastructure.auth.session.RedisSessionStore;
import com.msz.acc.infrastructure.auth.session.RefreshTokenStore;
import com.msz.acc.infrastructure.captcha.CaptchaService;
import com.msz.acc.infrastructure.auth.DemoLoginGuard;
import com.msz.acc.infrastructure.captcha.CaptchaTestModeGuard;
import com.msz.acc.infrastructure.crypto.AesGcmCipher;
import com.msz.acc.infrastructure.crypto.FixedKeyProvider;
import com.msz.acc.infrastructure.crypto.HmacSignatureVerifier;
import com.msz.acc.infrastructure.crypto.KeyProvider;
import com.msz.acc.infrastructure.gateway.HttpChannelClient;
import com.msz.acc.infrastructure.gateway.HttpChannelStatementSource;
import com.msz.acc.infrastructure.gateway.MapperFlowStatementReader;
import com.msz.acc.infrastructure.gateway.PaymentChannelGateway;
import com.msz.acc.infrastructure.gateway.RealnameChannelGateway;
import com.msz.acc.infrastructure.logging.LogMasker;
import com.msz.acc.infrastructure.redis.AccLettuceStringRedisOps;
import com.msz.acc.infrastructure.redis.HashTailStore;
import com.msz.acc.infrastructure.redis.InMemoryStringRedisOps;
import com.msz.acc.infrastructure.redis.RedisHashTailStore;
import com.msz.acc.infrastructure.tx.TransactionBoundaryFilter;
import com.msz.acc.infrastructure.tx.TransactionalMapperProxy;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.DaoSupport;
import com.msz.acc.repository.IdempotencyRecordMapper;
import com.msz.acc.repository.JdbcIdempotencyStore;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.acc.repository.ReconcileTaskMapper;
import com.msz.acc.repository.RequestSqlSessionHolder;
import com.msz.acc.repository.WalletBindingMapper;
import com.msz.acc.repository.WalletFlowMapper;
import com.msz.common.evidence.HashChainService;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.IdGenException;
import com.msz.common.idgen.SnowflakeIdGenerator;
import com.msz.common.redis.StringRedisOps;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.DispatcherType;
import org.apache.ibatis.session.SqlSessionFactory;
import org.flywaydb.core.Flyway;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import javax.sql.DataSource;
import java.io.PrintWriter;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.SQLFeatureNotSupportedException;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.LongSupplier;
import com.msz.acc.pojo.vo.SessionView;

/**
 * ACC 接口层装配（S5）：端口适配（Captcha/实名通道/支付通道/账单/验签）、
 * 数据层（DaoSupport.SqlSessionFactory + 事务感知 Mapper 代理）、各 Flow、
 * 鉴权 Filter（order 1，/acc/*）与事务边界 Filter（order 2，/acc/*）。
 *
 * <p>测试凭据口径：KeyProvider/JWT/回调验签/指纹均为固定测试凭据（生产经 KMS/配置注入）；
 * Redis 用 {@link InMemoryStringRedisOps} 兜底（M1 无 Redis 部署）；数据源为占位实现
 * （M1 模块化单体，真实 DataSource 由部署环境注入，本模块任何会话级 DB 调用将明确失败）。</p>
 */
@Configuration
@EnableConfigurationProperties(AccProperties.class)
public class AccConfiguration {

    /**
     * JWT 白名单路径（无 token 放行；callback/internal 由内部 Token 鉴权；会话登录/换发为
     * 「无短 token 时的必经入口」）。**不含 {@code /acc/auth/logout}**——登出需要有效短 token
     * 或有效长 token Cookie，白名单化只会削弱保护。匹配走**路径段边界**
     * （{@link AuthPathMatcher}），{@code /acc/auth/loginAny} 之类的近似路径不得放行。
     *
     * <p><b>小程序会话端点</b>：{@code POST /acc/auth/miniprogram/login} 与
     * {@code POST /acc/auth/miniprogram/refresh} 同为「无短 token 的必经入口」，故按**路径段前缀**
     * {@code /acc/auth/miniprogram} 一次覆盖（将来新增第三个子端点无需再改白名单）；
     * 段边界语义保证 {@code /acc/auth/miniprogramX} 不会被放行。</p>
     */
    public static final Set<String> NO_AUTH_PATHS = Set.of(
            "/acc/captcha", "/acc/register", "/acc/realname/status",
            "/acc/realname/callback", "/acc/internal",
            "/acc/auth/login", "/acc/auth/refresh", "/acc/auth/miniprogram",
            "/acc/auth/demo-login");

    private static final String KEY_ID = "k1";
    private static final String FINGERPRINT_SECRET = "acc-fingerprint-test-secret";

    private static final Logger log = LoggerFactory.getLogger(AccConfiguration.class);

    // ---------- 加密 ----------

    @Bean
    public KeyProvider keyProvider() {
        return new FixedKeyProvider(Map.of(KEY_ID, testKey()));
    }

    @Bean
    public AesGcmCipher aesGcmCipher(KeyProvider keyProvider) {
        return new AesGcmCipher(keyProvider);
    }

    private static SecretKey testKey() {
        byte[] bytes = new byte[32];
        for (int i = 0; i < bytes.length; i++) {
            bytes[i] = (byte) (i + 1);
        }
        return new SecretKeySpec(bytes, "AES");
    }

    // ---------- 数据层 ----------

    @Bean
    public DaoSupport daoSupport(AesGcmCipher cipher) {
        return new DaoSupport(cipher, KEY_ID);
    }

    /**
     * 数据源：`acc.db-url` 为空时返回 M1 占位实现（工厂/映射器创建不触连，任何 DB 调用即明确失败）；
     * 非空时返回真实连接池，并由下方的 {@code accFlyway} 在启动期执行 `db/migration` 建表
     * （变更 enable-acc-real-datasource：真库迁移失败即启动失败，不静默退回占位）。
     */
    @Bean
    public DataSource accDataSource(AccProperties properties) {
        String dbUrl = properties.getDbUrl();
        if (dbUrl == null || dbUrl.isBlank()) {
            return new PlaceholderDataSource();
        }
        return org.springframework.boot.jdbc.DataSourceBuilder.create()
                // ACC 只依赖 mariadb-java-client（见 pom），故驱动显式固定；
                // 连接 MySQL 8 时 URL 用 jdbc:mariadb://（MariaDB 驱动兼容 MySQL 8）。
                .driverClassName("org.mariadb.jdbc.Driver")
                .url(dbUrl)
                .username(properties.getDbUser())
                .password(properties.getDbPassword())
                .build();
    }

    /**
     * 真库形态的迁移入口：只在 `acc.db-url` 非空时装配。
     *
     * <p><b>为什么不走自动配置</b>：占位数据源的 {@code getConnection()} 必抛
     * 「ACC M1 未配置真实数据源」；Flyway 自动配置只要看到 DataSource bean 就会在启动期迁移，
     * 于是无库形态连上下文都起不来（2026-12-04 实测 80 个 @SpringBootTest 用例全红）。
     * 自动配置已在 {@code application.yml} 的 {@code spring.autoconfigure.exclude} 中排除，
     * 迁移改由本 bean 承担，`initMethod = "migrate"` 保持「连不上/迁移失败即启动失败」的口径。</p>
     */
    @Bean(initMethod = "migrate")
    @ConditionalOnExpression("'${acc.db-url:}'.length() > 0")
    public Flyway accFlyway(DataSource dataSource) {
        return Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .load();
    }

    @Bean
    public SqlSessionFactory sqlSessionFactory(DaoSupport daoSupport, DataSource dataSource) {
        return daoSupport.factory(dataSource);
    }

    /**
     * ACC 启动期只读预热（W131）：仅在真实数据源形态装配，并在 Flyway 迁移完成之后、
     * Web 服务开始接受请求之前执行（Bean 初始化阶段，不用 ApplicationRunner，避免出现
     * “已 Started 但预热尚未完成”的窗口）。
     *
     * <p>预热查询均为只读且使用占位账号/哈希，不写库、不读业务数据；失败只记 WARN。</p>
     */
    @Bean
    @ConditionalOnExpression("'${acc.db-url:}'.length() > 0")
    public AccWarmup accWarmup(AccountMapper accountMapper, WalletFlowMapper walletFlowMapper,
                               ShardingRouter shardingRouter, Flyway accFlyway, Clock clock) {
        AccWarmup warmup = new AccWarmup(accountMapper, walletFlowMapper, shardingRouter, clock);
        warmup.run();
        return warmup;
    }

    /** 请求级会话持有器：ThreadLocal 绑定 + 首次触库惰性开启 + 无请求上下文降级（design D2/D4/D7）。 */
    @Bean
    public RequestSqlSessionHolder requestSqlSessionHolder(SqlSessionFactory factory) {
        return new RequestSqlSessionHolder(factory);
    }

    /** Mapper 事务感知代理工厂：每次调用转发到当前请求会话的 Mapper（design D3）。 */
    @Bean
    public TransactionalMapperProxy transactionalMapperProxy(RequestSqlSessionHolder holder) {
        return new TransactionalMapperProxy(holder);
    }

    @Bean
    public AccountMapper accountMapper(TransactionalMapperProxy mapperProxy) {
        return mapper(mapperProxy, AccountMapper.class);
    }

    @Bean
    public RealnameRecordMapper realnameRecordMapper(TransactionalMapperProxy mapperProxy) {
        return mapper(mapperProxy, RealnameRecordMapper.class);
    }

    @Bean
    public WalletFlowMapper walletFlowMapper(TransactionalMapperProxy mapperProxy) {
        return mapper(mapperProxy, WalletFlowMapper.class);
    }

    @Bean
    public WalletBindingMapper walletBindingMapper(TransactionalMapperProxy mapperProxy) {
        return mapper(mapperProxy, WalletBindingMapper.class);
    }

    @Bean
    public ReconcileTaskMapper reconcileTaskMapper(TransactionalMapperProxy mapperProxy) {
        return mapper(mapperProxy, ReconcileTaskMapper.class);
    }

    @Bean
    public IdempotencyRecordMapper idempotencyRecordMapper(TransactionalMapperProxy mapperProxy) {
        return mapper(mapperProxy, IdempotencyRecordMapper.class);
    }

    /**
     * 幂等存储（design D4）：公共执行器 {@code IdempotencyExecutor} 依赖的 {@link IdempotencyStore} 抽象，
     * ACC 侧实现仍是 acc_idempotency_record 的 DB 语义（{@link JdbcIdempotencyStore}），不切 Redis。
     */
    @Bean
    public IdempotencyStore idempotencyStore(IdempotencyRecordMapper idempotencyRecordMapper) {
        return new JdbcIdempotencyStore(idempotencyRecordMapper);
    }

    /**
     * Mapper 装配：**事务感知动态代理**（{@link TransactionalMapperProxy}，design D3）。
     *
     * <p>每个 Mapper Bean 仍是单例（名称/返回类型/全部构造注入点不变），但不再持有固定会话：
     * 每次方法调用向 {@link RequestSqlSessionHolder} 索取**当前请求会话**上的真实 Mapper，一个请求内
     * 的所有数据访问因此落在同一会话/连接上，由请求级事务边界统一提交或回滚
     * （{@link TransactionBoundaryFilter}：正常返回提交、未捕获异常回滚、{@code finally} 关闭会话并归还连接）。
     * 会话在请求**首次真正访问数据库**时才惰性开启，不触库的请求不占用连接；非 Web 调用路径
     * （测试夹具/脚本/将来的定时任务）退化为「单次自动提交会话 + 调用后关闭」。</p>
     *
     * <p><b>历史缺陷记录（2026-09-15 真机联调，任务组 10.2，不得改写）</b>：原实现为
     * {@code factory.openSession()}——会话长驻且 {@code autoCommit=false}、事务永不提交，真实库下出现
     * 「写不落库（接口返 200 但 {@code closed_at} 仍为 NULL）」与「读陈旧（外部已提交的变更查不到）」
     * 两个缺陷（控制器测试全 mock Mapper、DAO 测试用自动提交，装配层会话语义此前无覆盖）。
     * 当时以「自动提交 + 长驻会话」止血，残留跨表无原子性、无事务边界、并发共享会话三项风险；
     * 该三项已由本装配切换（{@code fix-acc-transaction-boundary}）收敛为请求级会话 + 请求级事务边界。</p>
     */
    private static <T> T mapper(TransactionalMapperProxy mapperProxy, Class<T> type) {
        return mapperProxy.create(type);
    }

    // ---------- 公共组件 ----------

    @Bean
    public IdGenerator idGenerator() {
        // M1 雪花轨：号段源 L3 fast-fail（无号段依赖部署）
        return new SnowflakeIdGenerator(1L, System::currentTimeMillis,
                bizTag -> {
                    throw new IdGenException("号段不可用（M1 未部署）");
                },
                (level, message) -> {
                },
                new DefaultIdGenMetrics(), new SnowflakeIdGenerator.Config());
    }

    @Bean
    public Clock clock() {
        return Clock.systemUTC();
    }

    /** 秒级时钟（毫秒）：会话 TTL / 宽限窗口判定用，与 {@link Clock} 分离以便测试注入固定时刻。 */
    @Bean
    public LongSupplier sessionEpochMillis(Clock clock) {
        return clock::millis;
    }

    /**
     * Redis 端口（S5 既有端口，**2026-09-15 扩展为「由配置决定实现」**）：配置了
     * {@code acc.redis.host} → {@link AccLettuceStringRedisOps}（生产，Lettuce 直接依赖 + 可选 AUTH +
     * 有界超时 2s/1s）；未配置 → {@link InMemoryStringRedisOps}（单测/演练兜底）。
     *
     * <p><b>口径（用户裁决 R-A6）</b>：不引 spring-data-redis 全家桶；生产**必须**配置 Redis 且与网关
     * 同实例，否则会话族与吊销名单不共享 ⇒ 登出/踢人失效——本端口同时服务验证码/哈希链尾，
     * 故仍按 {@code acc.redis.host} 择实现；而**会话存储**的择实现已改为显式开关
     * {@code acc.session.store}（L1/R-A8 缺 host 即启动失败；C1/R-A11 反向「memory + 已配 host」同样启动失败），
     * 见 {@link #sessionStore}。</p>
     *
     * <p>销毁：不显式声明 {@code destroyMethod}——Spring 会按「返回类型可达的 public close()/shutdown()」
     * 自动推断（Lettuce 实现是 {@code AutoCloseable}，内存实现没有该方法，框架会自行跳过），
     * 显式写死 {@code close} 会在内存实现上校验失败（真实缺陷，2026-09-15 由全量测试发现）。</p>
     */
    @Bean
    public StringRedisOps stringRedisOps(AccProperties properties) {
        String host = properties.getRedis().getHost();
        if (host == null || host.isBlank()) {
            log.warn("acc.redis.host 未配置：会话存储使用进程内兜底实现——"
                    + "仅限单元测试/演练，生产部署必须配置 Redis（否则登出与踢人无效）");
            return new InMemoryStringRedisOps();
        }
        return new AccLettuceStringRedisOps(host.trim(), properties.getRedis().getPort(),
                properties.getRedis().getUsername(), properties.getRedis().getPassword());
    }

    /**
     * 会话存储端口（design D2/D3/D8 + L1 修复裁定 R-A8）：由**显式开关**
     * {@code acc.session.store=memory|redis}（默认 {@code memory}）决定实现。
     *
     * <ul>
     *   <li>{@code redis}：生产语义——{@link RedisSessionStore}（Lua 原子写入 + fail-closed），
     *       且**必须配置 {@code acc.redis.host}**；缺失即抛 {@link IllegalStateException} **启动失败**，
     *       不再静默退化为进程内存储（否则换发/登出写下的吊销名单与网关读的不是同一份，登出/踢人静默失效）。</li>
     *   <li>{@code memory}：{@link InMemorySessionStore}（仅单元测试/演练），**不触碰 Redis**；此时
     *       {@code acc.redis.host} **必须为空**——已配置却仍取 {@code memory}（含默认值）即抛
     *       {@link IllegalStateException} **启动失败**（C1/R-A11，见下）。</li>
     *   <li>其它取值：拼错即启动失败（避免「写了 redis-xxx 却静默走内存」这类配置事故）。</li>
     * </ul>
     *
     * <p><b>L1 记录（2026-09-16 复评修复波）</b>：原实现以 {@code acc.redis.host} 是否为空隐式择实现，
     * 「未配置」与「显式选内存」不可区分——生产漏配 host 即失去吊销能力却照常启动，与 spec
     * `acc-session`「会话存储不可用时快速失败、绝不签发无法吊销的 token」相悖。现改为显式开关 +
     * 缺 host 启动失败，并把「生产必须设 {@code acc.session.store=redis}」写入部署件与服务基线。</p>
     *
     * <p><b>C1 加严（裁定 R-A11，2026-09-16）</b>：单向校验仍留一个静默降级口——生产配了
     * {@code acc.redis.host} 却漏设 {@code acc.session.store=redis}（默认 {@code memory}）时照常启动，
     * 会话族与吊销名单只落进程内 ⇒ 登出/踢人**静默失效**（安全洞）。故校验改为**两方向对称**：
     * {@code redis} 而缺 host 失败、{@code memory} 而已配 host 失败；合法组合只有
     * 「{@code redis} + 非空 host」（生产）与「{@code memory} + 空 host」（本地/测试）。</p>
     *
     * <p>存储运行期不可用时实现抛 {@link SessionStoreUnavailableException}，经
     * {@link com.msz.acc.controller.GlobalExceptionHandler} 统一映射 **503 + 5003**：
     * 登录/换发/登出**快速失败**，绝不签发无法吊销的 token。</p>
     */
    @Bean
    public SessionStore sessionStore(AccProperties properties, StringRedisOps stringRedisOps,
                                     Clock clock) {
        String store = properties.getSession().getStore() == null
                ? "" : properties.getSession().getStore().trim().toLowerCase();
        LongSupplier sessionClock = clock::millis;
        if ("memory".equals(store)) {
            String host = properties.getRedis().getHost();
            if (host != null && !host.isBlank()) {
                throw new IllegalStateException("检测到 acc.redis.host 已配置但 acc.session.store=memory（默认）："
                        + "会话存储会退化为进程内实现，登出/踢人将失效。"
                        + "请显式设置 acc.session.store=redis（生产）或清空 acc.redis.host（本地/测试）");
            }
            return new InMemorySessionStore(sessionClock);
        }
        if ("redis".equals(store)) {
            String host = properties.getRedis().getHost();
            if (host == null || host.isBlank()) {
                throw new IllegalStateException("acc.session.store=redis 需配置 acc.redis.host（生产会话存储）："
                        + "缺少 Redis 时会话族与吊销名单无法与网关共享 ⇒ 登出/踢人失效；"
                        + "本地/测试请显式设 acc.session.store=memory");
            }
            return new RedisSessionStore(stringRedisOps, sessionClock);
        }
        throw new IllegalStateException("acc.session.store=" + properties.getSession().getStore()
                + " 非法：仅支持 memory（测试/演练）| redis（生产，需配 acc.redis.host）");
    }

    @Bean
    public ShardingRouter shardingRouter() {
        return new ShardingRouter();
    }

    @Bean
    public HashChainService hashChainService() {
        return new HashChainService();
    }

    @Bean
    public HashTailStore hashTailStore(StringRedisOps ops, HashChainService chainService) {
        return new RedisHashTailStore(ops, chainService.genesisHash());
    }

    @Bean
    public AmountPolicy amountPolicy() {
        return new AmountPolicy();
    }

    @Bean
    public MaskingPolicy maskingPolicy() {
        return new MaskingPolicy();
    }

    @Bean
    public LogMasker logMasker() {
        return new LogMasker();
    }

    @Bean
    public RealnameStatusMachine realnameStatusMachine() {
        return new RealnameStatusMachine();
    }

    @Bean
    public ReconcileDecision reconcileDecision() {
        return new ReconcileDecision();
    }

    @Bean
    public HmacFingerprint hmacFingerprint() {
        return new HmacFingerprint(FINGERPRINT_SECRET);
    }

    // ---------- 端口适配（S4 接口的真实实现） ----------

    @Bean
    public CaptchaService captchaService(StringRedisOps ops, IdGenerator idGenerator, Clock clock,
                                         AccProperties properties) {
        return new CaptchaService(ops, idGenerator, clock, properties.getCaptcha().isTestMode());
    }

    /**
     * 人机验证测试模式启动守卫（spec `acc-session`「人机验证测试可见性的受控开关」，design D1）：
     * 四条安全约束在启动期**统一判定**，不散落到各端点。
     *
     * <ul>
     *   <li>默认关（{@code acc.captcha.test-mode=false}）→ 无动作；</li>
     *   <li>生产环境标识（Spring profile 以 {@code prod} 开头，如 {@code prod} / {@code production} /
     *       {@code prod-cn}）下开启 → 抛 {@link IllegalStateException}，
     *       Spring 上下文刷新失败、进程不进入服务状态（fail-fast）；</li>
     *   <li>非生产开启 → 输出**一条** WARN，写明仅限压测/联调；</li>
     *   <li>关闭时测试端点返回 404 由控制器保证（{@link com.msz.acc.controller.CaptchaController}），
     *       验证链路与票据一次性语义不因此改变。</li>
     * </ul>
     */
    @Bean
    public CaptchaTestModeGuard captchaTestModeGuard(AccProperties properties, Environment environment) {
        CaptchaTestModeGuard guard = new CaptchaTestModeGuard(properties.getCaptcha().isTestMode(), log);
        guard.enforce(List.of(environment.getActiveProfiles()));
        return guard;
    }

    /**
     * 演示登录开关启动守卫（PRD 34 R1）：默认关；生产标识下开启即 fail-fast；开启但缺固定口令/号码白名单
     * 同样 fail-fast；非生产开启输出一条 WARN。关闭态入口由 {@code DemoLoginFlow} 返回 404。
     */
    @Bean
    public DemoLoginGuard demoLoginGuard(AccProperties properties, Environment environment) {
        DemoLoginGuard guard = new DemoLoginGuard(properties.getDemoLogin(), log);
        guard.enforce(List.of(environment.getActiveProfiles()));
        return guard;
    }

    /** 演示登录编排（固定口令 + 号码白名单 + 审计；会话签发复用 SessionFlow）。 */
    @Bean
    public com.msz.acc.application.DemoLoginFlow demoLoginFlow(SessionFlow sessionFlow, AccProperties properties,
                                                               Clock clock, Logger sessionAuditLogger) {
        return new com.msz.acc.application.DemoLoginFlow(sessionFlow, properties, clock, sessionAuditLogger);
    }

    /** 演示登录控制器（演示专用端点，复用会话 Cookie 与 SessionView 装配口径）。 */
    @Bean
    public com.msz.acc.controller.DemoLoginController demoLoginController(
            com.msz.acc.application.DemoLoginFlow demoLoginFlow, SessionCookie sessionCookie,
            AccProperties properties) {
        return new com.msz.acc.controller.DemoLoginController(demoLoginFlow, sessionCookie,
                new SessionViewAssembler(effectiveAccessTokenTtlSeconds(properties),
                        properties.getSession().getRefreshTokenTtlSeconds()));
    }

    @Bean
    public HttpChannelClient httpChannelClient() {
        return new HttpChannelClient();
    }

    @Bean
    public RealnameChannelPort realnameChannelPort(HttpChannelClient client, AccProperties properties,
                                                   ObjectMapper mapper) {
        return new RealnameChannelGateway(client, properties.getChannel().getRealnameBaseUrl(),
                properties.getRealnameAuthorizeUrlTemplate(), mapper);
    }

    @Bean
    public PaymentChannelPort paymentChannelPort(HttpChannelClient client, AccProperties properties,
                                                 ObjectMapper mapper) {
        return new PaymentChannelGateway(client, properties.getChannel().getPaymentBaseUrl(), mapper);
    }

    @Bean
    public ChannelStatementSource channelStatementSource(HttpChannelClient client, AccProperties properties,
                                                         ObjectMapper mapper) {
        return new HttpChannelStatementSource(client, properties.getChannel().getStatementBaseUrl(), mapper);
    }

    @Bean
    public FlowStatementReader flowStatementReader(WalletFlowMapper walletFlowMapper, ShardingRouter shardingRouter) {
        return new MapperFlowStatementReader(walletFlowMapper, shardingRouter);
    }

    @Bean
    public ReconcileExecutor reconcileExecutor(ChannelStatementSource channelStatementSource,
                                               FlowStatementReader flowStatementReader) {
        return new InlineReconcileExecutor(channelStatementSource, flowStatementReader);
    }

    @Bean
    public HmacSignatureVerifier signatureVerifier(AccProperties properties) {
        return new HmacSignatureVerifier(properties.getCallbackSecret());
    }

    // ---------- 应用层 ----------

    @Bean
    public RegisterFlow registerFlow(CaptchaPort captchaPort, RealnameChannelPort realnameChannelPort,
                                     RealnameCallbackFlow realnameCallbackFlow,
                                     AccountMapper accountMapper, RealnameRecordMapper realnameRecordMapper,
                                     IdGenerator idGenerator, HmacFingerprint hmacFingerprint, Clock clock) {
        return new RegisterFlow(captchaPort, realnameChannelPort, realnameCallbackFlow, accountMapper,
                realnameRecordMapper, idGenerator, hmacFingerprint, clock);
    }

    @Bean
    public RealnameCallbackFlow realnameCallbackFlow(SignatureVerifier signatureVerifier,
                                                     RealnameRecordMapper realnameRecordMapper,
                                                     AccountMapper accountMapper, IdGenerator idGenerator,
                                                     RealnameStatusMachine statusMachine, Clock clock) {
        return new RealnameCallbackFlow(signatureVerifier, realnameRecordMapper, accountMapper,
                idGenerator, statusMachine, clock);
    }

    @Bean
    public WalletFlowQueryService walletFlowQueryService(WalletFlowMapper walletFlowMapper,
                                                         ShardingRouter shardingRouter, Clock clock) {
        return new WalletFlowQueryService(walletFlowMapper, shardingRouter, clock);
    }

    @Bean
    public RecordFlowService recordFlowService(WalletFlowMapper walletFlowMapper, HashChainService hashChainService,
                                               HashTailStore hashTailStore, AmountPolicy amountPolicy,
                                               IdGenerator idGenerator, ShardingRouter shardingRouter) {
        return new RecordFlowService(walletFlowMapper, hashChainService, hashTailStore,
                amountPolicy, idGenerator, shardingRouter);
    }

    @Bean
    public BindFlow bindFlow(AccountMapper accountMapper, WalletBindingMapper walletBindingMapper,
                             PaymentChannelPort paymentChannelPort, IdempotencyStore idempotencyStore,
                             IdGenerator idGenerator, Clock clock) {
        return new BindFlow(accountMapper, walletBindingMapper, paymentChannelPort,
                idempotencyStore, idGenerator, clock);
    }

    @Bean
    public ReconcileFlow reconcileFlow(ReconcileTaskMapper reconcileTaskMapper,
                                       IdempotencyStore idempotencyStore, IdGenerator idGenerator,
                                       ReconcileExecutor reconcileExecutor, ReconcileDecision reconcileDecision,
                                       Clock clock) {
        return new ReconcileFlow(reconcileTaskMapper, idempotencyStore, idGenerator,
                reconcileExecutor, reconcileDecision, clock);
    }

    @Bean
    public CloseFlow closeFlow(AccountMapper accountMapper, RealnameRecordMapper realnameRecordMapper, Clock clock) {
        return new CloseFlow(accountMapper, realnameRecordMapper, clock);
    }

    @Bean
    public FundsAuditService fundsAuditService(WalletFlowMapper walletFlowMapper,
                                               ReconcileTaskMapper reconcileTaskMapper,
                                               ShardingRouter shardingRouter, Clock clock) {
        return new FundsAuditService(walletFlowMapper, reconcileTaskMapper, shardingRouter, clock);
    }

    /** 会话凭据生命周期流程（登录签发 / 换发轮换 / 重用检测 / 登出吊销）。 */
    @Bean
    public SessionFlow sessionFlow(SessionStore sessionStore, AccountMapper accountMapper,
                                   CaptchaPort captchaPort, HmacFingerprint hmacFingerprint,
                                   AccessTokenIssuer accessTokenIssuer, RefreshTokenStore refreshTokenStore,
                                   Logger sessionAuditLogger) {
        return new SessionFlow(sessionStore, accountMapper, captchaPort, hmacFingerprint,
                accessTokenIssuer, refreshTokenStore, sessionAuditLogger);
    }

    // ---------- 鉴权与事务边界(2026-09-15:网关为唯一鉴权点,服务内改为信任网关透传的身份头) ----------

    /** JWT 编解码器:仍用于**签发**(登录/注册签发 token);验签职责已移交网关。 */
    @Bean
    public JwtCodec jwtCodec(Clock clock) {
        return new JwtCodec(clock);
    }

    /**
     * 短 token 签发器（任务 3.6）：有效期取 {@code acc.session.access-token-ttl-seconds}（默认 900s），
     * **真正生效但夹紧到 {@code [60, 900]}**（FIX-1/B6）——上限 = 网关策略上限
     * （{@code gateway.auth.access-token-max-ttl} 15m + 容差），配置超出区间即启动 WARN 并按边界签发，
     * 保持「ACC 签发值 ≤ 网关上限 − 容差」不变式（原实现完全忽略该键，属误导性配置面）。
     */
    @Bean
    public AccessTokenIssuer accessTokenIssuer(JwtCodec jwtCodec, AccProperties properties, Clock clock) {
        long effective = effectiveAccessTokenTtlSeconds(properties);
        return new AccessTokenIssuer(jwtCodec, properties.getJwtSecret(), effective, clock);
    }

    /**
     * 有效短 token 有效期（秒）：配置值夹紧到 {@code [60, 900]}，越界即 WARN（不阻断启动）。
     *
     * <p>签发器与会话族内 jti 绑定共用本方法，保证「实际签发时长」与「族记录里记的到期时刻」同源。</p>
     */
    private long effectiveAccessTokenTtlSeconds(AccProperties properties) {
        long configured = properties.getSession().getAccessTokenTtlSeconds();
        long effective = AccessTokenIssuer.effectiveTtlSeconds(configured);
        if (effective != configured) {
            log.warn("acc.session.access-token-ttl-seconds={} 超出允许区间 [{}s, {}s]（上限 = 网关策略 "
                            + "gateway.auth.access-token-max-ttl 15m + 容差）：已夹紧为 {}s",
                    configured, AccessTokenIssuer.ACCESS_TOKEN_TTL_MIN_SECONDS,
                    AccessTokenIssuer.ACCESS_TOKEN_TTL_SECONDS, effective);
        }
        return effective;
    }

    /** refresh 签发/判定/轮换（design D2/D6）：TTL 与宽限窗口来自 {@code acc.session.*}。 */
    @Bean
    public RefreshTokenStore refreshTokenStore(SessionStore sessionStore, JwtCodec jwtCodec,
                                               AccProperties properties, Clock clock) {
        return new RefreshTokenStore(sessionStore, jwtCodec, properties.getJwtSecret(),
                properties.getSession().getRefreshTokenTtlSeconds(),
                properties.getSession().getRotationGraceSeconds(),
                effectiveAccessTokenTtlSeconds(properties), clock::millis);
    }

    /** 安全审计日志（重放/登出事件）：独立 logger 名，便于接入安全告警与日志留存口径。 */
    @Bean
    public Logger sessionAuditLogger() {
        return LoggerFactory.getLogger("acc.session.audit");
    }

    /**
     * 会话端点 Cookie 口径（R-A7，design D6）：`HttpOnly; Secure; SameSite=<配置>;
     * Path=/api/v1/acc/auth`（**对外路径**，网关改写前口径，与 openapi 文档一致）；
     * Max-Age = refresh 有效期。
     *
     * <p><b>FIX-1/B8 守门</b>：{@code acc.session.cookie-secure=false} 时启动打 WARN 并写明
     * 「仅本地/测试；生产必须 true」——不做 fail-fast（会打断本地 HTTP 演练），但误配必须可机器检知：
     * 关闭 Secure 意味着 7 天 refresh 可能在明文链路上下发（spec R5 要求 Secure）。</p>
     */
    @Bean
    public SessionCookie sessionCookie(AccProperties properties) {
        if (!properties.getSession().isCookieSecure()) {
            log.warn("acc.session.cookie-secure=false：refresh Cookie 不带 Secure 属性，无法阻止明文链路下发"
                    + "（7 天长效凭据）——仅限本地/测试环境；生产必须 acc.session.cookie-secure=true（HTTPS 入口）");
        }
        return SessionCookie.forSessionEndpoints(properties.getSession().getCookieName(),
                properties.getSession().isCookieSecure(), properties.getSession().getCookieSameSite(),
                SessionCookie.SESSION_PATH, properties.getSession().getRefreshTokenTtlSeconds());
    }

    /** 换发/仅凭 Cookie 登出的来源校验（R-A3 + R-A15）：跨源允许列表来自 {@code acc.session.allowed-origins}。 */
    @Bean
    public OriginValidator originValidator(AccProperties properties) {
        return new OriginValidator(properties.getSession().getAllowedOrigins());
    }

    /**
     * 会话控制器（openapi v1.2.0 `/acc/auth/{login,refresh,logout}`）。
     *
     * <p>{@code SessionView.expiresIn} 用**有效**短 token 有效期（与签发同源，FIX-1/B6）：
     * 配置被调小时若仍回报 900，客户端会拿着已过期的短 token 继续用。</p>
     */
    @Bean
    public AuthController authController(SessionFlow sessionFlow, OriginValidator originValidator,
                                         SessionCookie sessionCookie, JwtCodec jwtCodec,
                                         AccProperties properties, Clock clock) {
        return new AuthController(sessionFlow, originValidator, sessionCookie,
                new SessionViewAssembler(effectiveAccessTokenTtlSeconds(properties),
                        properties.getSession().getRefreshTokenTtlSeconds()),
                jwtCodec, properties.getJwtSecret(), clock);
    }

    @Bean
    public TrustedHeaderAuthFilter trustedHeaderAuthFilter() {
        return new TrustedHeaderAuthFilter(NO_AUTH_PATHS);
    }

    /**
     * 鉴权过滤器注册（order 1）。
     *
     * <p><b>FIX-1/F5</b>：显式声明只服务 {@code DispatcherType.REQUEST}。不声明时 Spring Boot 会走启发式
     * （{@code AbstractFilterRegistrationBean#determineDispatcherTypes}：过滤器是
     * {@code OncePerRequestFilter} 就给全部派发类型）——一次父类替换或派发方式变化就会让请求级会话
     * 作用域被重入（见 {@code RequestSqlSessionHolder#beginRequest} 的拒绝口径）。</p>
     */
    @Bean
    public FilterRegistrationBean<TrustedHeaderAuthFilter> trustedHeaderAuthFilterRegistration(
            TrustedHeaderAuthFilter filter) {
        FilterRegistrationBean<TrustedHeaderAuthFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setOrder(1);
        registration.addUrlPatterns("/acc/*");
        registration.setDispatcherTypes(DispatcherType.REQUEST);
        return registration;
    }

    @Bean
    public TransactionBoundaryFilter transactionBoundaryFilter(RequestSqlSessionHolder holder) {
        return new TransactionBoundaryFilter(holder);
    }

    /**
     * 事务边界过滤器注册（design D5）：order 2 —— 紧随鉴权过滤器（order 1）之后、控制器之前，
     * 同一个 {@code /acc/*} 口径；进入请求只标记作用域（不取连接），结束提交/回滚并关闭会话。
     *
     * <p><b>FIX-1/F5</b>：显式声明只服务 {@code DispatcherType.REQUEST}——本过滤器持有请求级事务语义，
     * 被 {@code FORWARD}/{@code ERROR}/{@code ASYNC} 派发重入会让外层事务被顶替、连接泄漏
     * （{@code beginRequest} 已加显式拒绝作为兜底，见 {@code RequestSqlSessionHolder}）。</p>
     */
    @Bean
    public FilterRegistrationBean<TransactionBoundaryFilter> transactionBoundaryFilterRegistration(
            TransactionBoundaryFilter filter) {
        FilterRegistrationBean<TransactionBoundaryFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setOrder(2);
        registration.addUrlPatterns("/acc/*");
        registration.setDispatcherTypes(DispatcherType.REQUEST);
        return registration;
    }

    /** M1 占位数据源：任何会话级连接均明确失败（工厂/映射器创建不触连）。 */
    private static final class PlaceholderDataSource implements DataSource {

        @Override
        public Connection getConnection() {
            return unavailableConnection();
        }

        @Override
        public Connection getConnection(String username, String password) {
            return unavailableConnection();
        }

        private static Connection unavailableConnection() {
            return (Connection) Proxy.newProxyInstance(
                    Connection.class.getClassLoader(),
                    new Class<?>[]{Connection.class},
                    (proxy, method, args) -> {
                        throw new UnsupportedOperationException(
                                "ACC M1 未配置真实数据源（部署环境注入），数据库调用不可用");
                    });
        }

        @Override
        public PrintWriter getLogWriter() {
            return null;
        }

        @Override
        public void setLogWriter(PrintWriter out) {
            // no-op
        }

        @Override
        public void setLoginTimeout(int seconds) {
            // no-op
        }

        @Override
        public int getLoginTimeout() {
            return 0;
        }

        @Override
        public java.util.logging.Logger getParentLogger() throws SQLFeatureNotSupportedException {
            throw new SQLFeatureNotSupportedException("M1 占位数据源");
        }

        @Override
        public <T> T unwrap(Class<T> iface) throws SQLException {
            if (iface.isInstance(this)) {
                return iface.cast(this);
            }
            throw new SQLException("不支持 unwrap: " + iface);
        }

        @Override
        public boolean isWrapperFor(Class<?> iface) {
            return iface.isInstance(this);
        }
    }
}
