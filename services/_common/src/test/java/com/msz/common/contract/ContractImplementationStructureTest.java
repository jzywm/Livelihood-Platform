package com.msz.common.contract;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.api.PageResult;
import com.msz.common.idempotency.IdempotencyRecord;
import com.msz.common.web.TraceId;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 契约与实现的结构一致性校验（tasks 6.1）。
 *
 * <p>覆盖本次新增的 3 项公共能力在契约侧（services/_common/openapi.yaml）与实现侧的映射结论：
 * 幂等键冲突视图 → B 契约先行待建；存证链校验结果 → B 契约先行待建；traceId → C 标量约定。
 * 并额外覆盖 A 类既有实现（Envelope / PageResult / ErrorCode）的字段集合一致性。</p>
 *
 * <p>有效性由反向验证兜底：改名任一被映射字段时校验必须判定为不一致。</p>
 */
class ContractImplementationStructureTest {

    private static final ContractSource CONTRACT = ContractSource.load();

    @Test
    @DisplayName("6.1: 公共契约可定位且 schema 齐备（结构校验的前置事实）")
    void ut_contract_source_is_reachable_and_schemas_present() {
        assertThat(CONTRACT.file()).isRegularFile();
        assertThat(CONTRACT.schemaNames()).contains(
                "TraceId", "Envelope", "ErrorCode", "PageResult",
                "EvidenceVerifyResult", "IdempotencyConflictDetail");
        assertThat(CONTRACT.schemaNames()).containsAll(ContractMapping.IMPLEMENTED.keySet());
        assertThat(CONTRACT.schemaNames()).containsAll(ContractMapping.PENDING.keySet());
    }

    @Test
    @DisplayName("6.1: 显式字段快照与 openapi.yaml 逐字段一致（对照表与契约不得漂移）")
    void ut_contract_field_snapshot_matches_yaml() {
        for (Map.Entry<String, Set<String>> entry : ContractMapping.CONTRACT_FIELDS.entrySet()) {
            ContractSource.SchemaView view = CONTRACT.schema(entry.getKey()).orElseThrow();
            assertThat(view.properties())
                    .as("schema %s 的契约字段与测试侧快照不一致", entry.getKey())
                    .isEqualTo(entry.getValue());
        }
    }

    @Test
    @DisplayName("6.1-A: Envelope 契约字段集合与 com.msz.common.api.Envelope 组件逐一一致")
    void ut_a_envelope_fields_match_java_record() {
        assertSameFields("Envelope", Envelope.class);
        assertThat(CONTRACT.schema("Envelope").orElseThrow().required())
                .containsExactlyInAnyOrder("code", "message", "traceId", "timestamp");
    }

    @Test
    @DisplayName("6.1-A: PageResult 契约字段集合与 com.msz.common.api.PageResult 组件逐一一致")
    void ut_a_page_result_fields_match_java_record() {
        assertSameFields("PageResult", PageResult.class);
        assertThat(CONTRACT.schema("PageResult").orElseThrow().required())
                .containsExactlyInAnyOrder("list", "total", "page", "pageSize");
    }

    @Test
    @DisplayName("6.1-A: ErrorCode 契约枚举值与 com.msz.common.api.ErrorCode 常量逐一一致")
    void ut_a_error_code_enum_matches_java_constants() {
        ContractSource.SchemaView view = CONTRACT.schema("ErrorCode").orElseThrow();
        assertThat(view.type()).hasValue("integer");
        assertThat(view.enumValues())
                .as("ErrorCode 契约枚举值与 Java 常量不一致")
                .containsExactlyInAnyOrderElementsOf(ContractMapping.javaIntConstants(ErrorCode.class));
    }

    @Test
    @DisplayName("6.1-B: IdempotencyConflictDetail 契约先行、实现待建（幂等能力）")
    void ut_b_idempotency_conflict_detail_is_pending() {
        assertPendingSchema("IdempotencyConflictDetail", "idempotencyKey");
        assertThat(ContractMapping.CONTRACT_FIELDS.get("IdempotencyConflictDetail"))
                .containsExactlyInAnyOrder("idempotencyKey", "firstTraceId");

        Set<String> recordFields = ContractMapping.javaFieldNames(IdempotencyRecord.class);
        assertThat(recordFields)
                .as("实现侧 IdempotencyRecord 是持久化快照，其字段集合不等于冲突视图")
                .contains("idempotencyKey")
                .isNotEqualTo(ContractMapping.CONTRACT_FIELDS.get("IdempotencyConflictDetail"));
    }

    @Test
    @DisplayName("6.1-B: EvidenceVerifyResult 契约先行、实现待建（存证链校验能力）")
    void ut_b_evidence_verify_result_is_pending() {
        assertPendingSchema("EvidenceVerifyResult", "valid");
        assertThat(ContractMapping.CONTRACT_FIELDS.get("EvidenceVerifyResult"))
                .containsExactlyInAnyOrder("valid", "brokenIndex", "brokenHash");
    }

    @Test
    @DisplayName("6.1-B/C 边界: 公共 schema 字段不含任何业务专有字段（公共层边界）")
    void ut_public_schemas_carry_no_business_fields() {
        for (String schema : ContractMapping.CONTRACT_FIELDS.keySet()) {
            for (String field : CONTRACT.schema(schema).orElseThrow().properties()) {
                for (String token : ContractMapping.BUSINESS_FIELD_TOKENS) {
                    assertThat(field.toLowerCase().contains(token.toLowerCase()))
                            .as("公共 schema %s 的字段 %s 命中业务专有词 %s", schema, field, token)
                            .isFalse();
                }
            }
        }
    }

    @Test
    @DisplayName("6.1-C: TraceId 标量 schema 与 web.TraceId 的头名、正则口径一致")
    void ut_c_trace_id_scalar_and_header_consistent() {
        ContractSource.SchemaView traceId = CONTRACT.schema("TraceId").orElseThrow();
        assertThat(traceId.type()).hasValue("string");
        assertThat(traceId.pattern()).hasValue("^[A-Za-z0-9._-]+$");
        assertThat(traceId.minLength()).hasValue(1);
        assertThat(traceId.maxLength()).hasValue(64);

        ContractSource.ParameterView header = CONTRACT.parameter("TraceIdHeader").orElseThrow();
        assertThat(header.parameterName()).hasValue(TraceId.HEADER_NAME);
        assertThat(TraceId.HEADER_NAME).isEqualTo("X-Request-Id");
        assertThat(header.in()).hasValue("header");
        assertThat(header.schemaRef()).hasValue("#/components/schemas/TraceId");

        Pattern contractPattern = Pattern.compile("^[A-Za-z0-9._-]{1,64}$");
        for (String sample : List.of("3f2a1b9c8d7e6f50", "trace_abc.123", "a-b_c.9", "-",
                "x".repeat(64), "x".repeat(65), "", "   ", "bad id with space", "有中文")) {
            assertThat(!TraceId.read(sample).isEmpty())
                    .as("样例 [%s] 的接受口径应与契约 pattern 一致", sample)
                    .isEqualTo(contractPattern.matcher(sample).matches());
        }
    }

    @Test
    @DisplayName("6.1: 新能力响应码在契约与实现侧同源（3008 幂等冲突 / 3007 存证链断链）")
    void ut_new_capability_response_codes_match_error_code() {
        assertThat(CONTRACT.response("IdempotencyConflict").orElseThrow().exampleCode())
                .hasValue(ErrorCode.IDEMPOTENCY_CONFLICT);
        assertThat(CONTRACT.response("EvidenceChainBroken").orElseThrow().exampleCode())
                .hasValue(ErrorCode.STATUS_NOT_ALLOWED);
    }

    @Test
    @DisplayName("6.1 反向验证: 改名被映射字段时校验判定为不一致（A 类与 B 类各一侧）")
    void ut_reverse_validation_detects_renamed_field() {
        Set<String> envelopeContract = ContractMapping.CONTRACT_FIELDS.get("Envelope");
        Set<String> envelopeImpl = ContractMapping.javaFieldNames(Envelope.class);
        assertThat(ContractMapping.consistent(envelopeContract, envelopeImpl))
                .as("基线：未改名前应判定一致，否则反向验证无意义")
                .isTrue();
        assertThat(ContractMapping.diff(envelopeContract, envelopeImpl)).isEmpty();

        Set<String> renamedImpl = ContractMapping.rename(envelopeImpl, "traceId", "traceNo");
        assertThat(ContractMapping.consistent(envelopeContract, renamedImpl))
                .as("实现侧 traceId 改名为 traceNo 后必须判定不一致")
                .isFalse();
        assertThat(ContractMapping.diff(envelopeContract, renamedImpl))
                .containsExactlyInAnyOrder("traceId", "traceNo");

        Set<String> conflictContract = ContractMapping.CONTRACT_FIELDS.get("IdempotencyConflictDetail");
        Set<String> renamedContract = ContractMapping.rename(conflictContract, "idempotencyKey", "idempotencyKeyId");
        assertThat(ContractMapping.consistent(renamedContract, conflictContract))
                .as("契约侧 idempotencyKey 改名后必须判定不一致")
                .isFalse();
        assertThat(ContractMapping.diff(renamedContract, conflictContract))
                .containsExactlyInAnyOrder("idempotencyKey", "idempotencyKeyId");
    }

    // ---------- 断言辅助 ----------

    private static void assertSameFields(String schema, Class<?> javaType) {
        Set<String> contractFields = ContractMapping.CONTRACT_FIELDS.get(schema);
        Set<String> javaFields = ContractMapping.javaFieldNames(javaType);
        assertThat(javaFields)
                .as("schema %s ↔ %s 字段集合不一致，差异: %s", schema, javaType.getName(),
                        ContractMapping.diff(contractFields, javaFields))
                .containsExactlyInAnyOrderElementsOf(contractFields);
        assertThat(CONTRACT.schema(schema).orElseThrow().properties())
                .as("schema %s 的契约字段与快照不一致", schema)
                .isEqualTo(contractFields);
    }

    private static void assertPendingSchema(String schema, String requiredField) {
        ContractSource.SchemaView view = CONTRACT.schema(schema).orElseThrow();
        assertThat(view.properties()).as("B 类 schema %s 契约字段为空", schema).isNotEmpty();
        assertThat(view.required()).as("B 类 schema %s 必填字段", schema).contains(requiredField);
        assertThat(ContractMapping.PENDING).containsKey(schema);
        assertThat(ContractMapping.landedCandidates(schema))
                .as("待建白名单已失效：%s 的实现类型已存在，请把 schema %s 迁入 ContractMapping.IMPLEMENTED 并改为字段集合校验", schema, schema)
                .isEmpty();
    }
}
