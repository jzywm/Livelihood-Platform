package com.msz.common.contract;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 契约 schema ↔ Java 实现类型的结构对照表（tasks 6.1）。
 *
 * <p>三类映射泾渭分明：</p>
 * <ul>
 *   <li><b>A 实现已有</b>：{@link #IMPLEMENTED}，契约字段集合必须与 Java record 组件逐一相等；</li>
 *   <li><b>B 契约先行、实现待建</b>：{@link #PENDING}，只断言 schema 存在、字段非空、无业务专有字段，
 *       并列出「实现落地时最可能的全限定类名」——任一候选出现即视为白名单失效，测试失败提醒迁入 A 类，
 *       绝不为了过测而新造 DTO；</li>
 *   <li><b>C 标量 schema</b>：无 Java 载体类型，按契约 pattern/长度与实现侧行为口径比对。</li>
 * </ul>
 *
 * <p>{@link #CONTRACT_FIELDS} 是一份显式字段快照，用途不是替代契约，而是防止「解析器静默丢字段」时
 * 校验变成空转：测试会断言快照与 openapi.yaml 逐字段相等，两侧任何一处漂移都会失败。</p>
 */
final class ContractMapping {

    /** A 类：契约 schema 名 → 实现侧 Java 类型。 */
    static final Map<String, Class<?>> IMPLEMENTED = implemented();

    /** B 类待建白名单：契约 schema 名 → 实现落地时的候选全限定类名。 */
    static final Map<String, List<String>> PENDING = pending();

    /** 契约字段的显式快照（本表必须与 openapi.yaml 逐字段一致）。 */
    static final Map<String, Set<String>> CONTRACT_FIELDS = contractFields();

    /**
     * 公共层边界（spec 公共层边界）：公共 schema 的字段名 MUST NOT 携带单一业务域专有名词。
     * 词表只收「一旦出现就必然来自某个业务域」的名词，不做模糊判定。
     */
    static final List<String> BUSINESS_FIELD_TOKENS = List.of(
            "merchant", "orderNo", "orderId", "recharge", "withdraw", "wallet", "refund",
            "settlement", "reconcile", "ledger", "userId", "memberId", "creditScore",
            "licenseNo", "realnameId", "sku", "spu");

    private ContractMapping() {
    }

    private static Map<String, Class<?>> implemented() {
        Map<String, Class<?>> map = new LinkedHashMap<>();
        map.put("Envelope", Envelope.class);
        map.put("PageResult", PageResult.class);
        return Collections.unmodifiableMap(map);
    }

    private static Map<String, List<String>> pending() {
        Map<String, List<String>> map = new LinkedHashMap<>();
        map.put("IdempotencyConflictDetail",
                List.of("com.msz.common.idempotency.IdempotencyConflictDetail"));
        map.put("EvidenceVerifyResult",
                List.of("com.msz.common.evidence.EvidenceVerifyResult"));
        return Collections.unmodifiableMap(map);
    }

    private static Map<String, Set<String>> contractFields() {
        Map<String, Set<String>> map = new LinkedHashMap<>();
        map.put("Envelope", new LinkedHashSet<>(List.of("code", "message", "data", "traceId", "timestamp")));
        map.put("PageResult", new LinkedHashSet<>(List.of("list", "total", "page", "pageSize")));
        map.put("IdempotencyConflictDetail", new LinkedHashSet<>(List.of("idempotencyKey", "firstTraceId")));
        map.put("EvidenceVerifyResult", new LinkedHashSet<>(List.of("valid", "brokenIndex", "brokenHash")));
        return Collections.unmodifiableMap(map);
    }

    /** 结构一致性判定：契约字段集合与实现字段集合必须完全相等（既不缺也不多）。 */
    static boolean consistent(Set<String> contractFields, Set<String> implementationFields) {
        return contractFields.equals(implementationFields);
    }

    /** 差异明细：契约有实现无（缺失）+ 实现有契约无（多余，含改名后的新旧两名）。 */
    static Set<String> diff(Set<String> contractFields, Set<String> implementationFields) {
        Set<String> diff = new LinkedHashSet<>();
        for (String field : contractFields) {
            if (!implementationFields.contains(field)) {
                diff.add(field);
            }
        }
        for (String field : implementationFields) {
            if (!contractFields.contains(field)) {
                diff.add(field);
            }
        }
        return diff;
    }

    /** 把字段集合中某个字段改名（反向验证：模拟实现侧/契约侧被改名的情形）。 */
    static Set<String> rename(Set<String> fields, String from, String to) {
        Set<String> renamed = new LinkedHashSet<>(fields);
        if (!renamed.remove(from)) {
            throw new IllegalArgumentException("被改名字段不存在: " + from);
        }
        renamed.add(to);
        return renamed;
    }

    /** Java 实现的字段集合：只接受 record（拒绝为过测而造的可变 DTO）。 */
    static Set<String> javaFieldNames(Class<?> type) {
        if (!type.isRecord()) {
            throw new IllegalArgumentException("A 类映射目标必须是 record: " + type.getName());
        }
        Set<String> names = new LinkedHashSet<>();
        for (RecordComponent component : type.getRecordComponents()) {
            names.add(component.getName());
        }
        return names;
    }

    /** Java 常量类的 int 静态常量值（ErrorCode 这类码值常量用）。 */
    static List<Integer> javaIntConstants(Class<?> type) {
        List<Integer> values = new ArrayList<>();
        for (Field field : type.getDeclaredFields()) {
            if (Modifier.isStatic(field.getModifiers()) && field.getType() == int.class) {
                try {
                    values.add(field.getInt(null));
                } catch (IllegalAccessException e) {
                    throw new IllegalStateException("读取常量失败: " + type.getName() + "." + field.getName(), e);
                }
            }
        }
        return values;
    }

    /** B 类待建白名单中「已经落地」的候选类型；非空即表示白名单过期，该 schema 应迁入 A 类。 */
    static List<String> landedCandidates(String schema) {
        List<String> landed = new ArrayList<>();
        for (String candidate : PENDING.getOrDefault(schema, List.of())) {
            if (typePresent(candidate)) {
                landed.add(candidate);
            }
        }
        return landed;
    }

    private static boolean typePresent(String className) {
        try {
            Class.forName(className, false, ContractMapping.class.getClassLoader());
            return true;
        } catch (ClassNotFoundException e) {
            return false;
        }
    }
}
