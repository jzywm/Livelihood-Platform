package com.msz.cred.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * CRED 配置载体（前缀 {@code cred}）：数据库、Redis、实例标识、出向依赖地址与超时、
 * OSS 占位、内部 Token 与加密密钥。
 *
 * <p>本类只做绑定与默认值，不含业务判断；所有敏感项由环境变量注入，仓库内不落真实值。
 * 端口不在此处：复用 Spring 的 {@code server.port}，由 {@code SERVER_PORT} 注入。</p>
 */
@ConfigurationProperties(prefix = "cred")
public class CredProperties {

    /** JDBC URL；未配置时装配层启动失败（真实数据源是硬前提）。 */
    private String dbUrl = "";
    private String dbUser = "";
    private String dbPassword = "";

    /** Redis URI；为空时是否允许进程内兜底，仅测试可置 true。 */
    private String redisUri = "";
    private boolean allowInMemoryRedis = false;

    /** 实例标识与雪花 workerId（多副本必须互不相同）。 */
    private String instanceId = "cred-local";
    private int workerId = 1;

    /** 幂等记录保留时长。 */
    private Duration idempotencyTtl = Duration.ofHours(24);

    /** 出向依赖地址与读取超时；未配置地址时走端口 stub。 */
    private String accBaseUrl = "";
    private long accReadTimeoutMs = 3000L;
    private String aicoreBaseUrl = "";
    private long aicoreReadTimeoutMs = 3000L;
    private String empBaseUrl = "";
    private long empReadTimeoutMs = 2000L;
    private String traceBaseUrl = "";
    private long traceReadTimeoutMs = 2000L;
    private String dashBaseUrl = "";
    private long dashReadTimeoutMs = 3000L;

    /** OSS 占位：本阶段只校验/回传对象键，不保存媒体原文。 */
    private String ossEndpoint = "";
    private String ossBucket = "";
    private String ossSignMode = "V4";
    private String ossAccessKeyId = "";
    private String ossAccessKeySecret = "";

    /** 服务端间共享内部 Token（头名 X-Internal-Token）。 */
    private String internalToken = "";

    /** L1/L2 字段加密与指纹密钥（本地由 .env.local 注入）。 */
    private String cryptoKey = "";
    private String hmacKey = "";

    public String getDbUrl() {
        return dbUrl;
    }

    public void setDbUrl(String dbUrl) {
        this.dbUrl = dbUrl;
    }

    public String getDbUser() {
        return dbUser;
    }

    public void setDbUser(String dbUser) {
        this.dbUser = dbUser;
    }

    public String getDbPassword() {
        return dbPassword;
    }

    public void setDbPassword(String dbPassword) {
        this.dbPassword = dbPassword;
    }

    public String getRedisUri() {
        return redisUri;
    }

    public void setRedisUri(String redisUri) {
        this.redisUri = redisUri;
    }

    public boolean isAllowInMemoryRedis() {
        return allowInMemoryRedis;
    }

    public void setAllowInMemoryRedis(boolean allowInMemoryRedis) {
        this.allowInMemoryRedis = allowInMemoryRedis;
    }

    public String getInstanceId() {
        return instanceId;
    }

    public void setInstanceId(String instanceId) {
        this.instanceId = instanceId;
    }

    public int getWorkerId() {
        return workerId;
    }

    public void setWorkerId(int workerId) {
        this.workerId = workerId;
    }

    public Duration getIdempotencyTtl() {
        return idempotencyTtl;
    }

    public void setIdempotencyTtl(Duration idempotencyTtl) {
        this.idempotencyTtl = idempotencyTtl;
    }

    public String getAccBaseUrl() {
        return accBaseUrl;
    }

    public void setAccBaseUrl(String accBaseUrl) {
        this.accBaseUrl = accBaseUrl;
    }

    public long getAccReadTimeoutMs() {
        return accReadTimeoutMs;
    }

    public void setAccReadTimeoutMs(long accReadTimeoutMs) {
        this.accReadTimeoutMs = accReadTimeoutMs;
    }

    public String getAicoreBaseUrl() {
        return aicoreBaseUrl;
    }

    public void setAicoreBaseUrl(String aicoreBaseUrl) {
        this.aicoreBaseUrl = aicoreBaseUrl;
    }

    public long getAicoreReadTimeoutMs() {
        return aicoreReadTimeoutMs;
    }

    public void setAicoreReadTimeoutMs(long aicoreReadTimeoutMs) {
        this.aicoreReadTimeoutMs = aicoreReadTimeoutMs;
    }

    public String getEmpBaseUrl() {
        return empBaseUrl;
    }

    public void setEmpBaseUrl(String empBaseUrl) {
        this.empBaseUrl = empBaseUrl;
    }

    public long getEmpReadTimeoutMs() {
        return empReadTimeoutMs;
    }

    public void setEmpReadTimeoutMs(long empReadTimeoutMs) {
        this.empReadTimeoutMs = empReadTimeoutMs;
    }

    public String getTraceBaseUrl() {
        return traceBaseUrl;
    }

    public void setTraceBaseUrl(String traceBaseUrl) {
        this.traceBaseUrl = traceBaseUrl;
    }

    public long getTraceReadTimeoutMs() {
        return traceReadTimeoutMs;
    }

    public void setTraceReadTimeoutMs(long traceReadTimeoutMs) {
        this.traceReadTimeoutMs = traceReadTimeoutMs;
    }

    public String getDashBaseUrl() {
        return dashBaseUrl;
    }

    public void setDashBaseUrl(String dashBaseUrl) {
        this.dashBaseUrl = dashBaseUrl;
    }

    public long getDashReadTimeoutMs() {
        return dashReadTimeoutMs;
    }

    public void setDashReadTimeoutMs(long dashReadTimeoutMs) {
        this.dashReadTimeoutMs = dashReadTimeoutMs;
    }

    public String getOssEndpoint() {
        return ossEndpoint;
    }

    public void setOssEndpoint(String ossEndpoint) {
        this.ossEndpoint = ossEndpoint;
    }

    public String getOssBucket() {
        return ossBucket;
    }

    public void setOssBucket(String ossBucket) {
        this.ossBucket = ossBucket;
    }

    public String getOssSignMode() {
        return ossSignMode;
    }

    public void setOssSignMode(String ossSignMode) {
        this.ossSignMode = ossSignMode;
    }

    public String getOssAccessKeyId() {
        return ossAccessKeyId;
    }

    public void setOssAccessKeyId(String ossAccessKeyId) {
        this.ossAccessKeyId = ossAccessKeyId;
    }

    public String getOssAccessKeySecret() {
        return ossAccessKeySecret;
    }

    public void setOssAccessKeySecret(String ossAccessKeySecret) {
        this.ossAccessKeySecret = ossAccessKeySecret;
    }

    public String getInternalToken() {
        return internalToken;
    }

    public void setInternalToken(String internalToken) {
        this.internalToken = internalToken;
    }

    public String getCryptoKey() {
        return cryptoKey;
    }

    public void setCryptoKey(String cryptoKey) {
        this.cryptoKey = cryptoKey;
    }

    public String getHmacKey() {
        return hmacKey;
    }

    public void setHmacKey(String hmacKey) {
        this.hmacKey = hmacKey;
    }
}