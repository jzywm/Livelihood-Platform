package com.msz.gateway.ratelimit;

import org.springframework.http.HttpMethod;

import java.util.Locale;

/**
 * 限流分级:推荐读路径 > AI(其它助手/AI 路径)> 资金(结算/资金路径)> 写 > 读。
 *
 * <p>推荐读路径只认 {@code /api/v1/assist/recommend}（含末尾斜杠），按账号使用独立
 * 60 次/分钟档，避免被 AI 对话 10 次/分钟档误限，也不影响其它助手接口。</p>
 */
public enum Tier {
    RECOMMEND, AI, FUNDS, WRITE, READ;

    public static Tier of(String path, String method) {
        if (isRecommendReadPath(path)) {
            return RECOMMEND;
        }
        if (path.startsWith("/api/v1/assist") || path.startsWith("/api/v1/aicore")) {
            return AI;
        }
        if (path.startsWith("/api/v1/settle") || path.startsWith("/api/v1/acc/funds")) {
            return FUNDS;
        }
        if (HttpMethod.POST.matches(method) || HttpMethod.PUT.matches(method)
                || HttpMethod.PATCH.matches(method) || HttpMethod.DELETE.matches(method)) {
            return WRITE;
        }
        return READ;
    }

    /** 仅 `/api/v1/assist/recommend` 命中推荐档；其它 assist 子路径（如 chat）仍归 AI 档。 */
    private static boolean isRecommendReadPath(String path) {
        return "/api/v1/assist/recommend".equals(path) || "/api/v1/assist/recommend/".equals(path);
    }

    public String key() {
        return name().toLowerCase(Locale.ROOT);
    }
}
