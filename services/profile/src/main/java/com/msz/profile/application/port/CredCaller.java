package com.msz.profile.application.port;

/**
 * 调 CRED 时原样转发的调用方身份（网关口径）。
 *
 * <p><b>为什么需要它</b>：CRED 的 {@code GET /cred/merchants/{merchantId}} 与
 * {@code GET /cred/scores/{subjectId}} 是前端 operation，dev profile 下由
 * {@code TrustedHeaderAuthFilter} 校验 {@code X-User-Id}（缺失 → 401 + 2001）与
 * {@code X-User-Role}（缺失/未知 → 403 + 2002）；服务端间没有第二个入口。因此画像侧调用
 * CRED 时必须把网关注入的调用方身份原样转发，不能自报、也不能只带内部 Token。</p>
 *
 * <p>本记录只承载身份事实，不含业务判断；{@code role} 可空（网关未注入时不伪造）。</p>
 *
 * @param accountId 调用方账户号（{@code X-User-Id}，非空白）
 * @param role      调用方角色（{@code X-User-Role}，可空）
 */
public record CredCaller(String accountId, String role) {
}