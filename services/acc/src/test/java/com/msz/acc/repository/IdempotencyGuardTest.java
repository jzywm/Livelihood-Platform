package com.msz.acc.repository;

import com.msz.acc.application.IdempotentWrites;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.common.idempotency.IdempotencyRecord;
import org.apache.ibatis.session.SqlSession;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * ACC 幂等用例（UT-C07/D04 口径）：执行器是 _common 的 {@code IdempotencyExecutor}，
 * 存储是 acc 侧 {@link JdbcIdempotencyStore}（仍落 acc_idempotency_record）。
 *
 * <p>类名沿用历史标识：私有 {@code IdempotencyGuard} 已于 tasks 4.5 删除，原断言（同 key 第二次
 * 返回首次结果、不同 key 各自执行、并发 20 线程仅执行一次）逐条保留，并补缺键 1001 / 跨场景同键 3008
 * 与「存储仍是 acc 表」三例。</p>
 */
class IdempotencyGuardTest extends AbstractDbTest {

    @Test
    @DisplayName("UT-C07: 同 key 两次 → 第二次返回首次 payload，action 仅执行一次")
    void sameKeyTwiceReturnsFirstPayload() {
        AtomicInteger executions = new AtomicInteger();
        try (SqlSession s = openSession()) {
            IdempotentWrites writes = writes(s);

            String first = writes.run("scene-a", "key-twice", () -> {
                executions.incrementAndGet();
                return "first-payload";
            });
            String second = writes.run("scene-a", "key-twice", () -> {
                executions.incrementAndGet();
                return "second-payload";
            });

            assertThat(first).isEqualTo("first-payload");
            assertThat(second).as("重复请求返回首次结果（3008 幂等口径）").isEqualTo("first-payload");
            assertThat(executions.get()).as("action 仅执行一次").isEqualTo(1);
        }
    }

    @Test
    @DisplayName("UT-C07: 不同 key 各自执行")
    void differentKeysExecuteIndependently() {
        AtomicInteger executions = new AtomicInteger();
        try (SqlSession s = openSession()) {
            IdempotentWrites writes = writes(s);

            String r1 = writes.run("scene-b", "key-1", () -> {
                executions.incrementAndGet();
                return "result-1";
            });
            String r2 = writes.run("scene-b", "key-2", () -> {
                executions.incrementAndGet();
                return "result-2";
            });

            assertThat(r1).isEqualTo("result-1");
            assertThat(r2).isEqualTo("result-2");
            assertThat(executions.get()).isEqualTo(2);
        }
    }

    @Test
    @DisplayName("UT-D04: 并发 20 线程同 key → action 恰执行 1 次、其余拿到首次结果")
    void concurrentSameKeyExecutesOnce() throws Exception {
        AtomicInteger executions = new AtomicInteger();
        String scene = "scene-c";
        String key = "concurrent-key";
        ExecutorService pool = Executors.newFixedThreadPool(20);
        try {
            List<Callable<String>> tasks = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                tasks.add(() -> {
                    try (SqlSession s = openSession()) {
                        return writes(s).run(scene, key, () -> {
                            executions.incrementAndGet();
                            return "first-result";
                        });
                    }
                });
            }

            List<Future<String>> futures = pool.invokeAll(tasks, 30, TimeUnit.SECONDS);
            List<String> results = new ArrayList<>();
            for (Future<String> future : futures) {
                results.add(future.get());
            }

            assertThat(executions.get()).as("并发同 key 仅执行 action 一次").isEqualTo(1);
            assertThat(results).hasSize(20).containsOnly("first-result");
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("spec 幂等键约定：缺 Idempotency-Key → 1001（参数类业务码，不落占位）")
    void missingKeyRejectedAsParamMissing() {
        try (SqlSession s = openSession()) {
            IdempotentWrites writes = writes(s);

            assertThatThrownBy(() -> writes.run("scene-a", "  ", () -> "unused"))
                    .isInstanceOfSatisfying(AccBusinessException.class,
                            e -> assertThat(e.code()).isEqualTo(1001));
            assertThat(s.getMapper(IdempotencyRecordMapper.class).selectByKey("  ")).isNull();
        }
    }

    @Test
    @DisplayName("spec 幂等键约定：同键被其它场景占用 → 3008（幂等冲突）")
    void sameKeyOtherSceneConflicts() {
        try (SqlSession s = openSession()) {
            IdempotentWrites writes = writes(s);

            assertThat(writes.run("scene-a", "key-conflict", () -> "first")).isEqualTo("first");
            assertThatThrownBy(() -> writes.run("scene-b", "key-conflict", () -> "second"))
                    .isInstanceOfSatisfying(AccBusinessException.class,
                            e -> assertThat(e.code()).isEqualTo(3008));
        }
    }

    @Test
    @DisplayName("存储语义不变：记录仍落 acc_idempotency_record（行即占位，payload 首次回填）")
    void storageIsStillAccTable() {
        try (SqlSession s = openSession()) {
            writes(s).run("scene-a", "key-row", () -> "payload");

            IdempotencyRecord row = s.getMapper(IdempotencyRecordMapper.class).selectByKey("key-row");
            assertThat(row).isNotNull();
            assertThat(row.bizScene()).isEqualTo("scene-a");
            assertThat(row.responsePayload()).isEqualTo("payload");
            assertThat(row.isPending()).isFalse();
        }
    }

    private static IdempotentWrites writes(SqlSession session) {
        return new IdempotentWrites(new JdbcIdempotencyStore(session.getMapper(IdempotencyRecordMapper.class)));
    }
}
