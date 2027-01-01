package com.msz.prod.application.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.support.FakeSessionFactory;
import com.msz.prod.support.FakeSupplierBindingMapper;
import com.msz.prod.support.FakeItemMapper;
import com.msz.prod.support.FakeSkuMapper;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 主体号解析点的三态契约（任务 3.2 / 3.5，spec「信用主体号在单一解析点确定」）。
 *
 * <p><b>为什么必须有这组用例</b>：{@code "m_" + accountId} 的拼接已被 P-66 取证判为**不等价**
 * （CRED 的 {@code merchant_id} 是入驻时发的雪花号，{@code account_id} 只是 {@code uk_account}
 * 唯一键）。这类错误的可怕之处在于它<b>不报错</b>——裸十进制会被 CRED 接受，静默查到别的主体，
 * 比现状的 {@code 504} 更难排查。故用用例把三态与 fail-closed 钉死：</p>
 * <ol>
 *   <li>{@code 已解析}：调用方已持有权威主体号（非 {@code s_} 前缀）时原样透传；</li>
 *   <li>{@code 已解析（P-66 方案②）}：{@code s_} 前缀读取该供应商 ACTIVE 绑定行第一条非空
 *       {@code cred_subject_id}，有映射即返回该主体号；</li>
 *   <li>{@code 未解析}：{@code s_} 前缀无绑定、或全部 {@code cred_subject_id} 为空/空白时保持
 *       {@code UNRESOLVED}，<b>绝不</b>用账户号加前缀拼接；</li>
 *   <li>{@code 无档案}：CRED 明确无记录时的归并态。</li>
 * </ol>
 */
class CredSubjectResolverTest {

    private FakeSupplierBindingMapper bindings;

    private CredSubjectResolver resolver;

    @BeforeEach
    void setUp() {
        bindings = new FakeSupplierBindingMapper();
        SqlSessionFactory sessionFactory = FakeSessionFactory.of(
                new FakeItemMapper(), bindings, new FakeSkuMapper());
        resolver = new CredSubjectResolver(sessionFactory);
    }

    @Test
    @DisplayName("三态之一 · 已解析：非 s_ 前缀的权威主体号原样透传，不做任何换算")
    void resolvedSubjectIsPassedThrough() {
        CredSubjectResolver.Resolution resolution = resolver.resolve("m_90001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.RESOLVED);
        assertThat(resolution.subjectId()).as("权威主体号原样送出").isEqualTo("m_90001");
        assertThat(resolution.isResolved()).isTrue();
        assertThat(resolution.isMissing()).isFalse();
    }

    @Test
    @DisplayName("三态之二 · 未解析：s_ 前缀有 ACTIVE 绑定但 cred_subject_id 为空 → 不拼账户号（fail-closed）")
    void unresolvedSupplierIdNeverFallsBackToAccountPrefix() {
        // 造一条生效绑定：若实现偷偷拼 "m_" + accountId，就会解析出 m_500001
        bindings.bind(500001L, "s_0001", "ACTIVE");

        CredSubjectResolver.Resolution resolution = resolver.resolve("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.UNRESOLVED);
        assertThat(resolution.subjectId())
                .as("MUST NOT 用账户号加前缀冒充权威映射，subjectId 必须为 null")
                .isNull();
        assertThat(resolution.supplierId()).as("原始供应商号保留，用于 WARN 与排查").isEqualTo("s_0001");
        assertThat(resolution.isResolved()).isFalse();
    }

    @Test
    @DisplayName("P-66 方案② · 已解析：s_ 前缀读取 ACTIVE 绑定行的 cred_subject_id 权威映射")
    void authoritativeMappingResolvesSupplierId() {
        bindings.bind(1002L, "s_0001", "ACTIVE", "m_2004");

        CredSubjectResolver.Resolution resolution = resolver.resolve("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.RESOLVED);
        assertThat(resolution.subjectId()).as("取绑定行上的权威主体号，不拼接账户号").isEqualTo("m_2004");
        assertThat(resolution.supplierId()).isEqualTo("s_0001");
        assertThat(resolution.isResolved()).isTrue();
        assertThat(resolution.isMissing()).isFalse();
    }

    @Test
    @DisplayName("P-66 方案② · 取第一条非空映射：空/空白行被跳过，DISABLED 行不参与")
    void firstNonBlankMappingOnActiveRowsWins() {
        bindings.bind(1001L, "s_0001", "ACTIVE", null);
        bindings.bind(1002L, "s_0001", "ACTIVE", "  ");
        bindings.bind(1003L, "s_0001", "ACTIVE", "m_2004");
        bindings.bind(1004L, "s_0001", "DISABLED", "m_9999");

        CredSubjectResolver.Resolution resolution = resolver.resolve("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.RESOLVED);
        assertThat(resolution.subjectId()).isEqualTo("m_2004");
    }

    @Test
    @DisplayName("P-66 方案② · 映射全为空白仍是 UNRESOLVED（fail-closed，不推断不拼串）")
    void allBlankMappingsRemainUnresolved() {
        bindings.bind(1001L, "s_0001", "ACTIVE", null);
        bindings.bind(1002L, "s_0001", "ACTIVE", "   ");

        CredSubjectResolver.Resolution resolution = resolver.resolve("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.UNRESOLVED);
        assertThat(resolution.subjectId()).isNull();
        assertThat(resolution.isMissing()).isTrue();
    }

    @Test
    @DisplayName("P-66 方案② · 仅 DISABLED 行带映射也不解析（DISABLED 视为未绑定）")
    void disabledBindingMappingIsIgnored() {
        bindings.bind(1002L, "s_0001", "DISABLED", "m_2004");

        CredSubjectResolver.Resolution resolution = resolver.resolve("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.UNRESOLVED);
        assertThat(resolution.subjectId()).isNull();
    }

    @Test
    @DisplayName("三态之二 · 未解析：无绑定时同样是未解析，且不截取尾部数字当主体号")
    void unresolvedWithoutBindingAlsoRejectsDigitTruncation() {
        CredSubjectResolver.Resolution resolution = resolver.resolve("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.UNRESOLVED);
        assertThat(resolution.subjectId())
                .as("MUST NOT 把 s_0001 截成 0001 —— 那是合法裸十进制，会被 CRED 接受并查错主体")
                .isNull();
    }

    @Test
    @DisplayName("三态之三 · 无档案：CRED 明确无记录时归并为 NO_RECORD，与未解析同为「无信用分」")
    void noRecordIsMissingToo() {
        CredSubjectResolver.Resolution resolution = resolver.noRecord("s_0001");

        assertThat(resolution.resolution()).isEqualTo(CredSubjectResolution.NO_RECORD);
        assertThat(resolution.subjectId()).isNull();
        assertThat(resolution.isMissing()).as("NO_RECORD 与 UNRESOLVED 都是「无信用分」").isTrue();
    }

    @Test
    @DisplayName("三态归并：已解析但 CRED 回空 → 归并为 NO_RECORD；未解析保持原态")
    void mergeWithProfileDistinguishesEmptyResultFromUnresolved() {
        CredSubjectResolver.Resolution resolved = resolver.resolve("m_90001");
        assertThat(resolver.mergeWithProfile(resolved, java.util.Optional.empty()))
                .as("送到 CRED 但对方无档案 → NO_RECORD")
                .isEqualTo(CredSubjectResolution.NO_RECORD);

        CredSubjectResolver.Resolution unresolved = resolver.resolve("s_0001");
        assertThat(resolver.mergeWithProfile(unresolved, java.util.Optional.empty()))
                .as("本域无映射 → 仍是 UNRESOLVED，不因空结果被误归为对方无档案")
                .isEqualTo(CredSubjectResolution.UNRESOLVED);
    }

    @Test
    @DisplayName("空 / null 输入不抛异常，按未解析处理（读接口不因缺供应商号整页失败）")
    void blankInputIsUnresolved() {
        assertThat(resolver.resolve(null).resolution()).isEqualTo(CredSubjectResolution.UNRESOLVED);
        assertThat(resolver.resolve("   ").resolution()).isEqualTo(CredSubjectResolution.UNRESOLVED);
        assertThat(resolver.resolve(null).subjectId()).isNull();
    }

    @Test
    @DisplayName("放开开关默认关闭：源码常量必须是 false（P-66 定档前不许出现放开路径）")
    void accountPrefixMappingIsDisabledByDefault() {
        assertThat(CredSubjectResolver.ACCOUNT_PREFIX_MAPPING_ENABLED)
                .as("拼接已被取证判为不等价，默认必须关闭")
                .isFalse();
    }
}
