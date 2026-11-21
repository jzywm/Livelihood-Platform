package com.msz.acc.pojo.bo;

/**
 * 注册结果：首次发起时 accountId 为空、携带 bizId/authorizeUrl/REALNAMING；
 * 幂等命中时回填 accountId + idempotent=true，并按 accountId 读回同一 bizId、重建同一 authorizeUrl
 * （契约 RegisterResult.required 含 bizId/authorizeUrl，D-ACC-03）。
 */
public record RegisterResult(Long accountId, String bizId, String authorizeUrl, String realNameStatus,
                             boolean idempotent) {
}
