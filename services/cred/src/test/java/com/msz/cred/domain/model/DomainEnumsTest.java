package com.msz.cred.domain.model;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/**
 * 七个领域枚举的取值清单与 {@code code()}/{@code from}/{@code valueOf} 双向解析。
 *
 * <p>取值断言逐字照抄 {@code services/cred/docs/er.md} §6 各表枚举列：清单既防止漏建值，
 * 也防止自创值（多一个值同样失败）。</p>
 */
class DomainEnumsTest {

    private static final Map<Class<? extends Enum<?>>, List<String>> EXPECTED = new LinkedHashMap<>();

    static {
        EXPECTED.put(AuditStatus.class, List.of("PENDING", "APPROVED", "REJECTED", "EXPIRED"));
        EXPECTED.put(CertStatus.class, List.of("VALID", "EXPIRING", "EXPIRED", "UNDER_REVIEW"));
        EXPECTED.put(CertType.class, List.of("LICENSE", "PERMIT", "HEALTH_CERT", "SKILL_CERT"));
        EXPECTED.put(SubjectType.class, List.of("MERCHANT", "PERSON", "SUPPLIER"));
        EXPECTED.put(ListType.class, List.of("RED", "BLACK"));
        EXPECTED.put(CommitmentStatus.class, List.of("COMMITTED", "REVOKED"));
        EXPECTED.put(PriceStatus.class, List.of("DRAFT", "PUBLISHED", "DISPUTED"));
    }

    @Test
    void declaresExactlyTheErValuesInOrder() {
        assertThat(EXPECTED).hasSize(7);
        for (Map.Entry<Class<? extends Enum<?>>, List<String>> entry : EXPECTED.entrySet()) {
            assertThat(constants(entry.getKey()))
                    .as("%s 的取值必须与 er.md §6 逐字一致", entry.getKey().getSimpleName())
                    .containsExactlyElementsOf(entry.getValue());
        }
    }

    @Test
    void standardValueOfResolvesEveryDeclaredValue() {
        for (Map.Entry<Class<? extends Enum<?>>, List<String>> entry : EXPECTED.entrySet()) {
            for (String name : entry.getValue()) {
                assertThat(valueOf(entry.getKey(), name).name())
                        .as("%s.valueOf(%s)", entry.getKey().getSimpleName(), name)
                        .isEqualTo(name);
            }
        }
    }

    @Test
    void codeAndFromRoundTripEveryValue() {
        for (Map.Entry<Class<? extends Enum<?>>, List<String>> entry : EXPECTED.entrySet()) {
            for (String name : entry.getValue()) {
                Enum<?> constant = valueOf(entry.getKey(), name);
                assertThat(codeOf(constant)).isEqualTo(name);
                assertThat(from(entry.getKey(), name))
                        .as("%s.from(%s)", entry.getKey().getSimpleName(), name)
                        .contains(constant);
                assertThat(from(entry.getKey(), "  " + name.toLowerCase() + "  "))
                        .as("%s.from(小写+空白)", entry.getKey().getSimpleName())
                        .contains(constant);
            }
        }
    }

    @Test
    void fromRejectsBlankAndUnknownValues() {
        for (Class<? extends Enum<?>> type : EXPECTED.keySet()) {
            assertThat(from(type, null)).as("%s.from(null)", type.getSimpleName()).isEmpty();
            assertThat(from(type, "")).as("%s.from(\"\")", type.getSimpleName()).isEmpty();
            assertThat(from(type, "   ")).as("%s.from(空白)", type.getSimpleName()).isEmpty();
            assertThat(from(type, "NOT_A_VALUE")).as("%s.from(未知值)", type.getSimpleName()).isEmpty();
        }
    }

    private static List<String> constants(Class<? extends Enum<?>> type) {
        return java.util.Arrays.stream(type.getEnumConstants()).map(Enum::name).toList();
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static Enum<?> valueOf(Class<? extends Enum<?>> type, String name) {
        return Enum.valueOf((Class) type, name);
    }

    private static String codeOf(Enum<?> constant) {
        try {
            return (String) constant.getClass().getMethod("code").invoke(constant);
        } catch (ReflectiveOperationException e) {
            throw new AssertionError("枚举缺少 code(): " + constant.getClass().getName(), e);
        }
    }

    @SuppressWarnings("unchecked")
    private static Optional<Enum<?>> from(Class<? extends Enum<?>> type, String raw) {
        try {
            Method method = type.getMethod("from", String.class);
            return (Optional<Enum<?>>) method.invoke(null, raw);
        } catch (ReflectiveOperationException e) {
            throw new AssertionError("枚举缺少 from(String): " + type.getName(), e);
        }
    }
}