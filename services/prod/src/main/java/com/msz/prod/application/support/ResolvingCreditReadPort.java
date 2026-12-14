package com.msz.prod.application.support;

import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import java.util.Objects;
import java.util.Optional;

/**
 * 信用只读端口的<b>主体号解析装饰器</b>：六个调用面与 CRED 客户端之间唯一的一层换算（design D3，任务 3.2 / 3.3）。
 *
 * <p><b>为什么用装饰器而不是让每个调用面各解析一次</b>：D3 明确把解析下沉到 {@link CreditReadPort}
 * 的边界上，理由是「① 放进 {@code CreditScores} 等于把 DB 依赖塞进纯函数；② 每个 Query 各调一次
 * Mapper 正是 P-50 的老路；③ 在 {@code CredClient} 内部静默重试会把『谁该负责解析』藏进 HTTP 客户端」。
 * 装饰器满足这三条：不碰 {@code CreditScores} 的纯粹性、不做逐调用点解析、也不把业务规则塞进
 * HTTP 客户端——{@code CredClient} 仍然只负责「发请求 + 翻译 HTTP 语义」。</p>
 *
 * <p><b>六个调用面零改动</b>：它们是按 {@link CreditReadPort} 注入的（{@code @Lazy CreditReadPort}），
 * 装配层把本装饰器包在 {@code CredClient} 外面之后，六个调用面拿到的仍是同一个接口，<b>代码一行不用改</b>
 * ——这正是 spec「六个调用面 MUST NOT 各自实现换算」的落地形态：它们连换算的存在都不需要知道。</p>
 *
 * <p><b>三态归并</b>（spec「信用主体号在单一解析点确定」）：</p>
 * <ul>
 *   <li>解析点给 {@code RESOLVED} → 正常送 CRED；CRED 回空则对外表现为
 *       {@code NO_RECORD}（无信用分）；</li>
 *   <li>解析点给 {@code UNRESOLVED} → <b>不发请求</b>，直接返回 {@link Optional#empty()}，由调用面按
 *       「无信用分」降级（{@code creditScore = 0} / {@code trusted = false}），并已由解析点打过含
 *       供应商号的 WARN；</li>
 *   <li>解析点给 {@code NO_RECORD} → 同样直接返回空。</li>
 * </ul>
 *
 * <p><b>失败语义不变</b>：只有解析通过之后的真实 CRED 超时 / 熔断才继续抛
 * {@code 5002}（→ 网关 {@code 504}）。「主体号解析不出」<b>不是</b>依赖故障，
 * MUST NOT 折成 {@code 504} + {@code 5002}（spec「依赖返回不可用的请求形态」）。</p>
 *
 * <p><b>红黑榜同源</b>：{@link #findRedBlackStatus(String)} 也先经解析点，解析不出即
 * {@link RedBlackStatus#NONE}（不上红榜也不上黑榜），不再把 {@code s_} 号直接交给派生逻辑。</p>
 */
public final class ResolvingCreditReadPort implements CreditReadPort {

    private final CreditReadPort delegate;

    private final CredSubjectResolver resolver;

    /**
     * @param delegate 真实 CRED 客户端（{@code CredClient}）或桩实现
     * @param resolver 主体号解析点（唯一换算落点）
     */
    public ResolvingCreditReadPort(CreditReadPort delegate, CredSubjectResolver resolver) {
        this.delegate = Objects.requireNonNull(delegate, "delegate");
        this.resolver = Objects.requireNonNull(resolver, "resolver");
    }

    /**
     * 取信用分：先解析主体号，解析不出即按「无信用分」返回空（不发请求、不折 504）。
     *
     * @param supplierIdOrSubjectId 本域供应商号（{@code s_} 前缀）或调用方已持有的权威主体号
     * @return 信用快照；未解析 / 无档案均为 {@link Optional#empty()}
     */
    @Override
    public Optional<CreditProfile> findCreditProfile(String supplierIdOrSubjectId) {
        CredSubjectResolver.Resolution resolution = resolver.resolve(supplierIdOrSubjectId);
        if (resolution.isMissing()) {
            // 解析不出权威主体号：按「无信用分」降级，不送 s_ 号、不截取、不加前缀（fail-closed，P-66）
            return Optional.empty();
        }
        Optional<CreditProfile> profile = delegate.findCreditProfile(resolution.subjectId());
        if (profile == null) {
            return Optional.empty();
        }
        if (profile.isEmpty()) {
            // CRED 明确无该主体记录 → 归并为 NO_RECORD，保证三态在同一处产出（日志可排查）
            resolver.noRecord(resolution.supplierId());
        }
        return profile;
    }

    /**
     * 取红黑榜状态：同样先解析；解析不出即 {@link RedBlackStatus#NONE}（无分不上榜）。
     *
     * @param supplierIdOrSubjectId 本域供应商号或权威主体号
     * @return {@code RED} / {@code BLACK} / {@code NONE}
     */
    @Override
    public RedBlackStatus findRedBlackStatus(String supplierIdOrSubjectId) {
        CredSubjectResolver.Resolution resolution = resolver.resolve(supplierIdOrSubjectId);
        if (resolution.isMissing()) {
            return RedBlackStatus.NONE;
        }
        RedBlackStatus status = delegate.findRedBlackStatus(resolution.subjectId());
        return status == null ? RedBlackStatus.NONE : status;
    }
}
