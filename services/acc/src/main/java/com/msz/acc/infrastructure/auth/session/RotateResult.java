package com.msz.acc.infrastructure.auth.session;

/**
 * 会话族轮换结果（{@code SessionStore.rotate} 的返回值，§10.1 族吊销竞态修复）。
 *
 * <p>族吊销是**不可逆状态**：轮换的判定必须落在存储的原子区内（内存实现持族锁、Redis 实现由
 * CAS 脚本前置判 {@code status}），并在吊销时以返回值表达——**不抛异常**（异常只留给存储不可用
 * → 503），使调用方在拿到 {@link #REVOKED} 时能就近拒绝签发，而不是先签出 token 再回滚。</p>
 */
public enum RotateResult {

    /** 轮换已提交：族记录覆盖为新 jti 并续期，refresh 映射已从旧 jti 迁移到新 jti。 */
    COMMITTED,

    /**
     * 族已吊销：**未做任何写入**——不续期族记录、不改 {@code currentJti}、不迁移 refresh 映射。
     * 调用方必须据此拒绝签发（401 + 2001），否则已登出的会话会被写回 ACTIVE 并续期 7 天。
     */
    REVOKED,

    /**
     * 族记录已不存在（到期/被清理）：同样**未做任何写入**——不得用调用方快照把族「复活」（D7）。
     * 调用方与 {@link #REVOKED} 同口径拒绝（401 + 2001）。
     */
    ABSENT
}
