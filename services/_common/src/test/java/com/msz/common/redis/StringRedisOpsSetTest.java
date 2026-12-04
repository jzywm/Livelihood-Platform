package com.msz.common.redis;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 2.3：{@link StringRedisOps#set(String, String, long)} 的接口侧契约（design D10）。
 *
 * <p>该原语以 <b>default 方法</b>加入，理由是 ACC / CRED / PROD / TRADE / PROFILE 及其测试替身
 * 共有十几个 {@code implements StringRedisOps} 实现类：加成抽象方法会让全仓 {@code mvn verify}
 * 编译红。本类钉住两件事——</p>
 * <ol>
 *   <li>既有六个原语 {@code incr / expire / get / getDel / setNx / eval} 仍是抽象方法且签名未变；</li>
 *   <li>只实现六原语的实现类调用 {@code set} 即抛 {@link UnsupportedOperationException}
 *       （不静默 no-op，避免「以为能 set 实际抛异常」的误判被吞掉）。</li>
 * </ol>
 */
class StringRedisOpsSetTest {

    /** 既有六原语：任一签名被改动即回归面炸开，逐个钉住。 */
    private static final List<String> LEGACY_PRIMITIVES =
            List.of("incr", "expire", "get", "getDel", "setNx", "eval");

    @Test
    @DisplayName("2.3: set 是接口上的 default 方法（加原语不逼迫既有实现类改代码）")
    void ut_set_is_default_method() throws Exception {
        Method set = StringRedisOps.class.getDeclaredMethod("set", String.class, String.class, long.class);

        assertThat(set.isDefault()).isTrue();
        assertThat(Modifier.isAbstract(set.getModifiers())).isFalse();
        assertThat(set.getReturnType()).isEqualTo(void.class);
        assertThat(set.getDeclaringClass()).isEqualTo(StringRedisOps.class);
        assertThat(set.getParameterTypes()).containsExactly(String.class, String.class, long.class);
    }

    @Test
    @DisplayName("2.3: 只实现六原语的实现类调用 set 即抛 UnsupportedOperationException（不静默 no-op）")
    void ut_default_set_throws_for_six_primitive_impl() {
        StringRedisOps sixOnly = new SixPrimitiveOps();

        assertThatThrownBy(() -> sixOnly.set("rider:loc:1", "121.5,31.2", 60))
                .isInstanceOf(UnsupportedOperationException.class)
                .hasMessageContaining("SET")
                .hasMessageContaining(SixPrimitiveOps.class.getName());
    }

    @Test
    @DisplayName("2.3: 六个既有原语仍为抽象方法，名称与参数/返回类型未变（只加方法不改签名）")
    void ut_legacy_primitives_unchanged() {
        List<String> legacyNames = Arrays.stream(StringRedisOps.class.getDeclaredMethods())
                .filter(method -> !"set".equals(method.getName()))
                .map(Method::getName)
                .toList();

        assertThat(legacyNames).containsExactlyInAnyOrderElementsOf(LEGACY_PRIMITIVES);
        assertThat(StringRedisOps.class.getDeclaredMethods())
                .filteredOn(method -> !"set".equals(method.getName()))
                .allSatisfy(method -> {
                    assertThat(method.isDefault())
                            .as("%s 必须仍是抽象方法", method.getName())
                            .isFalse();
                    assertThat(Modifier.isAbstract(method.getModifiers()))
                            .as("%s 必须仍是抽象方法", method.getName())
                            .isTrue();
                });

        assertThat(signature("incr", String.class)).isEqualTo(Long.class);
        assertThat(signature("expire", String.class, long.class)).isEqualTo(Boolean.class);
        assertThat(signature("get", String.class)).isEqualTo(String.class);
        assertThat(signature("getDel", String.class)).isEqualTo(String.class);
        assertThat(signature("setNx", String.class, String.class, long.class)).isEqualTo(Boolean.class);
        assertThat(signature("eval", String.class, List.class, List.class)).isEqualTo(Object.class);
    }

    private static Class<?> signature(String name, Class<?>... parameterTypes) {
        try {
            return StringRedisOps.class.getDeclaredMethod(name, parameterTypes).getReturnType();
        } catch (NoSuchMethodException e) {
            throw new AssertionError("原语签名被改动: " + name + Arrays.toString(parameterTypes), e);
        }
    }

    /** 只实现六个原语的实现类（模拟 ACC/CRED/PROD/TRADE/PROFILE 侧既有替身，未覆盖 SET）。 */
    private static final class SixPrimitiveOps implements StringRedisOps {

        @Override
        public Long incr(String key) {
            return 1L;
        }

        @Override
        public Boolean expire(String key, long seconds) {
            return true;
        }

        @Override
        public String get(String key) {
            return null;
        }

        @Override
        public String getDel(String key) {
            return null;
        }

        @Override
        public Boolean setNx(String key, String value, long ttlSeconds) {
            return true;
        }

        @Override
        public Object eval(String script, List<String> keys, List<String> args) {
            return null;
        }
    }
}