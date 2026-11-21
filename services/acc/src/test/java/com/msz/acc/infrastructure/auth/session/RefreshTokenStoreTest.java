package com.msz.acc.infrastructure.auth.session;

import com.msz.acc.infrastructure.auth.JwtCodec;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * §6.4：并发重试复用「当前 refresh」时的寿命口径。
 *
 * <p>族记录不因并发重试而续期，因此重签出的 refresh 也不得宣称比族更长的寿命——
 * 否则客户端拿到的是一张「看起来还有 7 天、服务端已不认」的凭据。</p>
 */
class RefreshTokenStoreTest {

    private static final String SECRET = "acc-jwt-fixture-secret-0123456789";

    /** 固定基准时刻（毫秒），签发时钟与族时钟取同一值，避免两个时钟不同源造成假绿。 */
    private static final long T0 = 1_760_000_000_000L;

    /** refresh 有效期 7 天。 */
    private static final long REFRESH_TTL_SECONDS = 604_800L;

    /** 并发宽限窗口 5 秒。 */
    private static final long GRACE_SECONDS = 5L;

    /** 短 token 有效期 15 分钟。 */
    private static final long ACCESS_TTL_SECONDS = 900L;

    @Test
    @DisplayName("§6.4 复用当前 refresh 时 exp 不得超过会话族到期")
    void currentRefreshTokenDoesNotOutliveFamily() {
        Clock frozen = Clock.fixed(Instant.ofEpochMilli(T0), ZoneOffset.UTC);
        JwtCodec codec = new JwtCodec(frozen);
        RefreshTokenStore store = new RefreshTokenStore(new InMemorySessionStore(() -> T0), codec, SECRET,
                REFRESH_TTL_SECONDS, GRACE_SECONDS, ACCESS_TTL_SECONDS, () -> T0);

        // 族只剩 60 秒：此时若按 refresh 有效期重签，就签出了一张比族多活 7 天的凭据
        long familyExpiresAtMillis = T0 + 60_000L;
        FamilyRecord family = new FamilyRecord("fam_t", 1001L, "CONSUMER", false,
                T0 - REFRESH_TTL_SECONDS * 1000L, familyExpiresAtMillis, FamilyRecord.STATUS_ACTIVE, "rf_cur",
                "rf_prev", T0 + 1_000L, Map.of(), Map.of());

        String token = store.current(family);

        long familyExpSeconds = familyExpiresAtMillis / 1000L;
        long exp = ((Number) codec.verify(token, SECRET).get("exp")).longValue();
        assertThat(exp)
                .as("refresh 的 exp 必须与族到期对齐（下取整最多早 1 秒）；只断上界无法区分 60 秒与退化成 1 秒")
                .isBetween(familyExpSeconds - 1, familyExpSeconds);
    }

    @Test
    @DisplayName("§6.4 族已过期时按 1 秒下限签发，绝不返回看似仍有效的长寿命凭据")
    void currentRefreshTokenOnExpiredFamilyUsesOneSecondFloor() {
        Clock frozen = Clock.fixed(Instant.ofEpochMilli(T0), ZoneOffset.UTC);
        JwtCodec codec = new JwtCodec(frozen);
        RefreshTokenStore store = new RefreshTokenStore(new InMemorySessionStore(() -> T0), codec, SECRET,
                REFRESH_TTL_SECONDS, GRACE_SECONDS, ACCESS_TTL_SECONDS, () -> T0);

        // 族已过期 10 秒：剩余为负，必须落到 1 秒下限而不是 refresh 配置有效期
        FamilyRecord expired = new FamilyRecord("fam_e", 1001L, "CONSUMER", false,
                T0 - REFRESH_TTL_SECONDS * 1000L, T0 - 10_000L, FamilyRecord.STATUS_ACTIVE, "rf_cur",
                "rf_prev", T0 - 5_000L, Map.of(), Map.of());

        long exp = ((Number) codec.verify(store.current(expired), SECRET).get("exp")).longValue();

        assertThat(exp)
                .as("过期族只能拿到 1 秒寿命的凭据（随后 consume 因族失效拒绝），不得长于 1 秒")
                .isEqualTo(T0 / 1000L + 1L);
    }
}
