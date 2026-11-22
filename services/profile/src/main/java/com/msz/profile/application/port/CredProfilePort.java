package com.msz.profile.application.port;

import java.util.Optional;

/**
 * CRED 商铺档案与信用分读取端口（任务 7.2，design D7）。
 *
 * <p><b>真实实现</b>：{@code infrastructure/client/CredProfileClient}——调 CRED
 * {@code GET /cred/merchants/{merchantId}}（档案）与 {@code GET /cred/scores/{subjectId}}
 * （信用分，取响应 {@code score}），带内部 Token 并转发调用方身份。测试可用任意桩实现替换，
 * 不需要起 CRED。</p>
 *
 * <p><b>返回语义</b>：</p>
 * <ul>
 *   <li>{@link Optional#empty()}：CRED 明确回 404（商户不存在）→ 应用层 {@code 404 + 3006}；</li>
 *   <li>有值且 {@code creditScore=null}：商户存在但 CRED 无该主体信用分记录 → 应用层
 *       {@code 200} + 无信用分 + {@code riskLevel=UNKNOWN}（不回落档案分、不另算）；</li>
 *   <li>{@link CredUnavailableException}：CRED 调不通 / 5xx / 响应不合法 → 应用层 {@code 5002}。</li>
 * </ul>
 *
 * <p><b>只读</b>：端口只有读取方法，没有写 CRED 的能力（C-10「只读，不写 CRED」）。</p>
 */
public interface CredProfilePort {

    /**
     * 读取商户档案与信用分。
     *
     * @param merchantId 商户业务号（契约形态，如 {@code m_20260825001}；由应用层先校验格式）
     * @param caller     原样转发给 CRED 的调用方身份（{@code X-User-Id} / {@code X-User-Role}）
     * @return 档案 + 信用分快照；CRED 回 404（商户不存在）时为 {@link Optional#empty()}
     * @throws CredUnavailableException CRED 不可用或响应不合法
     */
    Optional<CredMerchantSnapshot> fetch(String merchantId, CredCaller caller);
}