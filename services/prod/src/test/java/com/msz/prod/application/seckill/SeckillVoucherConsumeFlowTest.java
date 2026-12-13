package com.msz.prod.application.seckill;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.SeckillVoucherConsumeOutcome;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link SeckillVoucherConsumeFlow} 的类级单测（本变更 8.1；对应 pom ④「秒杀库存对账」的 90% 类级门槛）。
 *
 * <p><b>为什么要有这一层</b>：{@code SeckillVoucherConsumeTest} 走 HTTP，只能覆盖「真 Redis 替身能表达」的
 * 正常/已用/无 Token 三类；而核销用例有一批<b>只取决于脚本返回值形状</b>的分支（{@code eval} 返回
 * {@code null}、缺字段、非 3 元素、{@code byte[]}、单值、脚本抛异常……），HTTP 侧几乎造不出来。
 * 这里用 {@link ScriptedRedisOps} 把这些形状逐条钉死，既补齐门槛，也把「什么算无效凭证」写成可读规格。</p>
 *
 * <p><b>不改生产语义</b>：本类只断言 {@code consume} 的既有行为；唯一新增的收紧是「空白字段视同缺失」
 * （{@code isBlank}，见 {@code SeckillVoucherConsumeFlow#isBlank}），属坏数据处理，成功路径不受影响。</p>
 *
 * <p><b>断言口径</b>：一切失败一律 {@code 3007}（凭证无效/已核销/字段残缺同码，不新增错误码），
 * 只有「Redis 抛异常」是 {@code 5002}（依赖不可用，可重试）。{@code voucher} 空白/超长不触达 Redis
 * （{@code evalCalls == 0}），避免把脏参数拼进键空间。</p>
 */
class SeckillVoucherConsumeFlowTest {

    private static final String VOUCHER = "skv_unit_case";

    private ScriptedRedisOps redis;

    private SeckillVoucherConsumeFlow flow;

    @BeforeEach
    void setUp() {
        redis = new ScriptedRedisOps();
        flow = new SeckillVoucherConsumeFlow(redis);
    }

    @Test
    @DisplayName("8.1 生产脚本形态：单个 bulk 字符串（char(31) 分隔）→ 三字段正确解析")
    void delimitedStringResultIsParsed() {
        redis.result = "act_1\u001fitem_9001\u001f2";

        SeckillVoucherConsumeOutcome outcome = flow.consume(VOUCHER);

        assertThat(outcome.actId()).isEqualTo("act_1");
        assertThat(outcome.itemId()).isEqualTo("item_9001");
        assertThat(outcome.quantity()).isEqualTo(2);
        assertThat(redis.evalCalls).isEqualTo(1);
    }

    @Test
    @DisplayName("8.1 空串（键不存在 / 字段残缺）→ 3007")
    void emptyStringResultIsRejected() {
        redis.result = "";

        assertInvalid(flow, VOUCHER);
    }

    @Test
    @DisplayName("8.1 正常路径：三字符串字段 → actId/itemId/quantity，且只发一次 EVAL（脚本+键正确、无 ARGV）")
    void threeStringFieldsProduceOutcomeWithSingleEval() {
        redis.result = List.of("act_1", "item_9001", "2");

        SeckillVoucherConsumeOutcome outcome = flow.consume(VOUCHER);

        assertThat(outcome.actId()).isEqualTo("act_1");
        assertThat(outcome.itemId()).isEqualTo("item_9001");
        assertThat(outcome.quantity()).isEqualTo(2);
        assertThat(redis.evalCalls).isEqualTo(1);
        assertThat(redis.lastScript).isEqualTo(SeckillVoucherConsumeFlow.CONSUME_SCRIPT);
        assertThat(redis.lastKeys).containsExactly("prod:seckill:voucher:" + VOUCHER);
        assertThat(redis.lastArgs).isEmpty();
    }

    @Test
    @DisplayName("8.1 件数数值转换：前导零 / 首尾空白 / 整数上界 2147483647 均按十进制解析")
    void quantityIsParsedAsDecimalInteger() {
        redis.result = List.of("act_1", "item_9001", "007");
        assertThat(flow.consume(VOUCHER).quantity()).isEqualTo(7);

        redis.result = List.of("act_1", "item_9001", " 12 ");
        assertThat(flow.consume(VOUCHER).quantity()).isEqualTo(12);

        redis.result = List.of("act_1", "item_9001", Integer.toString(Integer.MAX_VALUE));
        assertThat(flow.consume(VOUCHER).quantity()).isEqualTo(Integer.MAX_VALUE);
    }

    @Test
    @DisplayName("8.1 返回 byte[] 字段（Lettuce 原始形态）→ 按 UTF-8 解码后照常返回")
    void byteArrayFieldsAreDecodedAsUtf8() {
        redis.result = List.of(
                "act_1".getBytes(StandardCharsets.UTF_8),
                "item_9001".getBytes(StandardCharsets.UTF_8),
                "3".getBytes(StandardCharsets.UTF_8));

        SeckillVoucherConsumeOutcome outcome = flow.consume(VOUCHER);

        assertThat(outcome.actId()).isEqualTo("act_1");
        assertThat(outcome.itemId()).isEqualTo("item_9001");
        assertThat(outcome.quantity()).isEqualTo(3);
    }

    @Test
    @DisplayName("8.1 HMGET 返回 nil（键不存在 / 已删除）→ 3007")
    void nullEvalResultIsRejected() {
        redis.result = null;

        assertInvalid(flow, VOUCHER);
    }

    @Test
    @DisplayName("8.1 返回字段数 < 3（空表 / 2 元素 / 单值标量）→ 3007")
    void fewerThanThreeFieldsIsRejected() {
        redis.result = List.of();
        assertInvalid(flow, VOUCHER);

        redis.result = List.of("act_1", "item_9001");
        assertInvalid(flow, VOUCHER);

        redis.result = "act_1";
        assertInvalid(flow, VOUCHER);
    }

    @Test
    @DisplayName("8.1 返回 Object[] 形态（脚本/驱动差异）→ 正常返回")
    void objectArrayResultIsAccepted() {
        redis.result = new Object[] {"act_1", "item_9001", "4"};

        assertThat(flow.consume(VOUCHER).quantity()).isEqualTo(4);
    }

    @Test
    @DisplayName("8.1 缺 actId / 缺 itemId / 缺 quantity → 3007（缺字段即残缺，不交给调用方）")
    void missingFieldsAreRejected() {
        redis.result = java.util.Arrays.asList(null, "item_9001", "1");
        assertInvalid(flow, VOUCHER);

        redis.result = java.util.Arrays.asList("act_1", null, "1");
        assertInvalid(flow, VOUCHER);

        redis.result = java.util.Arrays.asList("act_1", "item_9001", null);
        assertInvalid(flow, VOUCHER);
    }

    @Test
    @DisplayName("8.1 actId / itemId 空白（空串或纯空白）→ 3007（空白无法完成 C-16 的 itemId 匹配）")
    void blankIdentityFieldsAreRejected() {
        redis.result = List.of("", "item_9001", "1");
        assertInvalid(flow, VOUCHER);

        redis.result = List.of("act_1", "   ", "1");
        assertInvalid(flow, VOUCHER);
    }

    @Test
    @DisplayName("8.1 件数非数字 / ≤ 0 → 3007（0 与负数都不签收）")
    void nonPositiveOrNonNumericQuantityIsRejected() {
        redis.result = List.of("act_1", "item_9001", "abc");
        assertInvalid(flow, VOUCHER);

        redis.result = List.of("act_1", "item_9001", "0");
        assertInvalid(flow, VOUCHER);

        redis.result = List.of("act_1", "item_9001", "-2");
        assertInvalid(flow, VOUCHER);
    }

    @Test
    @DisplayName("8.1 凭证号 null / 空白 → 3007 且不触达 Redis（脏参数不入键空间）")
    void blankVoucherIsRejectedWithoutTouchingRedis() {
        assertInvalid(flow, null);
        assertInvalid(flow, "");
        assertInvalid(flow, "   ");

        assertThat(redis.evalCalls).as("空白凭证不得发 EVAL").isZero();
    }

    @Test
    @DisplayName("8.1 凭证号超长（>64）→ 3007 不触达 Redis；恰 64 字符仍会查 Redis（边界）")
    void overlongVoucherIsRejectedAtBoundary() {
        String overlong = "skv_" + "x".repeat(SeckillRedisKeys.VOUCHER_MAX_LENGTH);
        assertThat(overlong.length()).isGreaterThan(SeckillRedisKeys.VOUCHER_MAX_LENGTH);
        assertInvalid(flow, overlong);
        assertThat(redis.evalCalls).isZero();

        String atLimit = "x".repeat(SeckillRedisKeys.VOUCHER_MAX_LENGTH);
        redis.result = null;
        assertInvalid(flow, atLimit);
        assertThat(redis.evalCalls).as("恰在上限的凭证号照常查询（无效由 Redis 侧判定）").isEqualTo(1);
    }

    @Test
    @DisplayName("8.1 Redis 抛 RuntimeException → 5002（依赖不可用，可重试；不是 3007）")
    void redisFailureMapsToDependencyTimeout() {
        redis.failure = new IllegalStateException("Redis 不可用（脚本替身）");

        ProdBusinessException e = expectBusiness(VOUCHER);

        assertThat(e.code()).isEqualTo(ErrorCode.DEPENDENCY_TIMEOUT);
    }

    /** 断言「按无效凭证 3007 拒绝」，未抛异常即失败（防止「静默成功」被当成通过）。 */
    private static void assertInvalid(SeckillVoucherConsumeFlow target, String voucher) {
        try {
            target.consume(voucher);
        } catch (ProdBusinessException e) {
            assertThat(e.code())
                    .as("无效/已核销/字段残缺一律 3007")
                    .isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
            return;
        }
        throw new AssertionError("应抛 ProdBusinessException，但调用成功: voucher=" + voucher);
    }

    /** 执行本实例用例并取回业务异常；没抛异常即失败。 */
    private ProdBusinessException expectBusiness(String voucher) {
        return expectBusiness(flow, voucher);
    }

    /** 执行指定用例实例并取回业务异常；没抛异常即失败。 */
    private static ProdBusinessException expectBusiness(SeckillVoucherConsumeFlow target, String voucher) {
        try {
            target.consume(voucher);
        } catch (ProdBusinessException e) {
            return e;
        }
        throw new AssertionError("应抛 ProdBusinessException，但调用成功: voucher=" + voucher);
    }

    /**
     * 脚本化 {@link StringRedisOps}：只有 {@code eval} 有意义，返回值/异常由用例逐条指定。
     *
     * <p>其余五个原语一律 {@link UnsupportedOperationException}——核销路径不该碰它们，
     * 若被调用即暴露「用例走了不在设计内的路径」。</p>
     */
    private static final class ScriptedRedisOps implements StringRedisOps {

        /** {@code eval} 的返回值（{@code null} 表示 HMGET 全 nil / 空表）。 */
        private Object result;

        /** 非 {@code null} 时 {@code eval} 抛出它（模拟 Redis 不可用）。 */
        private RuntimeException failure;

        /** {@code eval} 被调用次数。 */
        private int evalCalls;

        private String lastScript;

        private List<String> lastKeys = new ArrayList<>();

        private List<String> lastArgs = new ArrayList<>();

        @Override
        public Long incr(String key) {
            throw new UnsupportedOperationException("核销路径不调用 incr");
        }

        @Override
        public Boolean expire(String key, long seconds) {
            throw new UnsupportedOperationException("核销路径不调用 expire");
        }

        @Override
        public String get(String key) {
            throw new UnsupportedOperationException("核销路径不调用 get（一次性必须走 EVAL，不允许先 GET）");
        }

        @Override
        public String getDel(String key) {
            throw new UnsupportedOperationException("核销路径不调用 getDel（凭证是 Hash，用 EVAL 取并删）");
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            throw new UnsupportedOperationException("核销路径不调用 setNx");
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            evalCalls++;
            lastScript = script;
            lastKeys = List.copyOf(keys);
            lastArgs = List.copyOf(args);
            if (failure != null) {
                throw failure;
            }
            return result;
        }
    }
}