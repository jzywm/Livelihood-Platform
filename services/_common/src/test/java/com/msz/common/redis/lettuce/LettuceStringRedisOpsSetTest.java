package com.msz.common.redis.lettuce;

import com.msz.common.redis.StringRedisOps;
import io.lettuce.core.SetArgs;
import io.lettuce.core.codec.Utf8StringCodec;
import io.lettuce.core.protocol.CommandArgs;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 2.3：{@link LettuceStringRedisOps} 覆盖 {@code set(key, value, ttlSeconds)}（design D10）。
 *
 * <p><b>不连真实 Redis</b>：该实现构造即建连（{@code RedisClient.create(...).connect()}），
 * 本机无 Redis，因此覆盖是否存在、TTL 单位是否为秒，用两层不拨号的证据：</p>
 * <ol>
 *   <li>反射：{@code set} 由 {@link LettuceStringRedisOps} 自己声明（真覆盖，不是继承接口 default），
 *       参数形状与接口一致 {@code (String key, String value, long ttlSeconds)}；</li>
 *   <li>源码结构：覆盖体使用 {@code SetArgs.Builder.ex(ttlSeconds)} + {@code sync.set(key, value, ...)}，
 *       即 {@code SET key value EX ttlSeconds} 的<b>秒</b>语义，不带 {@code NX}/{@code PX}。
 *       对照：{@link SetArgs.Builder#ex(long)} 生成的命令串为 {@code EX <n>}，而 {@code px} 为毫秒。</li>
 * </ol>
 *
 * <p>「未覆盖的实现调用即抛」的默认体断言见 {@code StringRedisOpsSetTest}。</p>
 */
class LettuceStringRedisOpsSetTest {

    /** 生产源码相对路径（surefire 以模块 basedir 为工作目录，另留仓库根兜底）。 */
    private static final String SOURCE_RELATIVE =
            "src/main/java/com/msz/common/redis/lettuce/LettuceStringRedisOps.java";

    @Test
    @DisplayName("2.3: LettuceStringRedisOps 自己声明了 set(String, String, long) 覆盖（非继承 default）")
    void ut_lettuce_declares_set_override() throws Exception {
        Method set = LettuceStringRedisOps.class.getDeclaredMethod("set", String.class, String.class, long.class);

        assertThat(set.getDeclaringClass()).isEqualTo(LettuceStringRedisOps.class);
        assertThat(set.isDefault()).isFalse();
        assertThat(set.getReturnType()).isEqualTo(void.class);
        assertThat(set.getParameterTypes()).containsExactly(String.class, String.class, long.class);
        assertThat(set.getParameterTypes())
                .as("覆盖方法的参数形状必须与接口 default 完全一致")
                .isEqualTo(StringRedisOps.class
                        .getMethod("set", String.class, String.class, long.class)
                        .getParameterTypes());
    }

    @Test
    @DisplayName("2.3: 覆盖体为 SET key value EX ttlSeconds（秒级 TTL、整串覆盖、不带 NX/PX）")
    void ut_override_body_is_set_ex_seconds() {
        String body = methodBody(readSource(), "public void set(String key, String value, long ttlSeconds)");

        assertThat(body).contains("SetArgs.Builder.ex(ttlSeconds)");
        assertThat(body).contains("sync.set(key, value");
        assertThat(body).as("EX 是秒、PX 是毫秒，此处必须走 EX").doesNotContain("px(");
        assertThat(body).as("覆盖写不得带 NX（那是 setNx 的语义）").doesNotContain("nx()");
        assertThat(body).as("TTL 单位是秒，不得做毫秒换算").doesNotContain("1000");
    }

    @Test
    @DisplayName("2.3: 对照——Lettuce SetArgs.ex(30) 的命令串是 \"EX 30\"（秒），px(30) 是毫秒")
    void ut_set_args_ex_is_seconds() {
        CommandArgs<String, String> ex = new CommandArgs<>(new Utf8StringCodec());
        SetArgs.Builder.ex(30).build(ex);
        assertThat(ex.toCommandString()).isEqualTo("EX 30");

        CommandArgs<String, String> px = new CommandArgs<>(new Utf8StringCodec());
        SetArgs.Builder.px(30).build(px);
        assertThat(px.toCommandString()).isEqualTo("PX 30");
    }

    private static String readSource() {
        List<Path> candidates = List.of(
                Path.of(SOURCE_RELATIVE),
                Path.of("services/_common").resolve(SOURCE_RELATIVE));
        for (Path candidate : candidates) {
            if (Files.isRegularFile(candidate)) {
                try {
                    return Files.readString(candidate, StandardCharsets.UTF_8);
                } catch (IOException e) {
                    throw new UncheckedIOException("读取生产源码失败: " + candidate.toAbsolutePath(), e);
                }
            }
        }
        throw new AssertionError("找不到生产源码 " + SOURCE_RELATIVE + "（工作目录 "
                + Path.of("").toAbsolutePath() + "），已尝试: " + candidates);
    }

    /** 取指定方法签名的花括号块（按括号配对截取，避免把后续方法算进来）。 */
    private static String methodBody(String source, String methodSignature) {
        int signatureAt = source.indexOf(methodSignature);
        assertThat(signatureAt).as("生产源码中未找到方法签名: %s", methodSignature).isGreaterThanOrEqualTo(0);

        int open = source.indexOf('{', signatureAt);
        assertThat(open).as("方法签名后没有方法体: %s", methodSignature).isGreaterThanOrEqualTo(0);

        int depth = 0;
        for (int i = open; i < source.length(); i++) {
            char c = source.charAt(i);
            if (c == '{') {
                depth++;
            } else if (c == '}') {
                depth--;
                if (depth == 0) {
                    return source.substring(open, i + 1);
                }
            }
        }
        throw new AssertionError("方法体括号不配对: " + methodSignature);
    }
}