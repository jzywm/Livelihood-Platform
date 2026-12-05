package com.msz.delivery.infrastructure.redis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 2.2 验收（R1/R2）：进程内 {@link InMemoryStringRedisOps} 七个方法的语义。
 *
 * <p>重点覆盖心跳/实时位置实际会用到的三条：{@code set}（覆盖写 + TTL，D10）、
 * {@code setNx}（去重窗口，D11）、{@code get}（读位置）。</p>
 */
class InMemoryStringRedisOpsTest {

    private final InMemoryStringRedisOps ops = new InMemoryStringRedisOps();

    @Test
    @DisplayName("set：覆盖写生效，且刷新 TTL（同一键重复写不残留旧值）")
    void setOverwritesValue() {
        ops.set("rider:loc:r_1", "114.51,38.02", 60);
        ops.set("rider:loc:r_1", "114.52,38.03", 60);

        assertThat(ops.get("rider:loc:r_1")).isEqualTo("114.52,38.03");
        assertThat(ops.size()).isEqualTo(1);
    }

    @Test
    @DisplayName("set/setNx：非正 TTL 抛 IllegalArgumentException（与 Redis SET ... EX 0 非法一致）")
    void nonPositiveTtlIsRejected() {
        assertThatThrownBy(() -> ops.set("k", "v", 0))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("ttlSeconds 必须为正");
        assertThatThrownBy(() -> ops.set("k", "v", -1))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ops.setNx("k", "v", 0))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("set：TTL 到期后 get 返回 null（且键被清理）")
    void valueExpiresAfterTtl() throws InterruptedException {
        ops.set("rider:loc:r_1", "114.51,38.02", 1);
        assertThat(ops.get("rider:loc:r_1")).isEqualTo("114.51,38.02");

        Thread.sleep(1_100L);

        assertThat(ops.get("rider:loc:r_1")).isNull();
        assertThat(ops.size()).isZero();
    }

    @Test
    @DisplayName("setNx：窗口内第二次返回 false，且不改写首次值（心跳 429 判定依据）")
    void setNxIsExclusive() {
        assertThat(ops.setNx("rider:hb:r_1", "1700000000000", 1)).isTrue();
        assertThat(ops.setNx("rider:hb:r_1", "1700000000001", 1)).isFalse();

        assertThat(ops.get("rider:hb:r_1")).isEqualTo("1700000000000");
    }

    @Test
    @DisplayName("getDel：取出即删除，第二次返回 null")
    void getDelRemovesKey() {
        ops.set("rider:hb:r_1", "1", 60);

        assertThat(ops.getDel("rider:hb:r_1")).isEqualTo("1");
        assertThat(ops.get("rider:hb:r_1")).isNull();
        assertThat(ops.getDel("rider:hb:r_1")).isNull();
    }

    @Test
    @DisplayName("expire：seconds<=0 等价删除；正常值只改 TTL 不改值")
    void expireSemantics() {
        ops.set("k", "v", 60);
        assertThat(ops.expire("k", 120)).isTrue();
        assertThat(ops.get("k")).isEqualTo("v");

        assertThat(ops.expire("k", 0)).isTrue();
        assertThat(ops.get("k")).isNull();
        assertThat(ops.expire("absent", 10)).isFalse();
    }

    @Test
    @DisplayName("incr：不存在时从 1 开始，之后逐次自增")
    void incrStartsAtOne() {
        assertThat(ops.incr("seq")).isEqualTo(1L);
        assertThat(ops.incr("seq")).isEqualTo(2L);
        assertThat(ops.get("seq")).isEqualTo("2");
    }

    @Test
    @DisplayName("eval：不仿真 Lua，明确抛 UnsupportedOperationException（D9/D11 不依赖脚本）")
    void evalIsRejected() {
        assertThatThrownBy(() -> ops.eval("return 1", List.of("k"), List.of()))
                .isInstanceOf(UnsupportedOperationException.class)
                .hasMessageContaining("不仿真 Lua")
                .hasMessageContaining("delivery.redis.uri");
    }

    @Test
    @DisplayName("诊断方法：size/clear 只影响本实例")
    void diagnostics() {
        InMemoryStringRedisOps other = new InMemoryStringRedisOps();
        ops.set("a", "1", 60);
        ops.set("b", "2", 60);

        assertThat(ops.size()).isEqualTo(2);
        ops.clear();
        assertThat(ops.size()).isZero();
        assertThat(other.size()).isZero();
    }
}