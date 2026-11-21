package com.msz.cred.infrastructure.http;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * 出向 HTTP 客户端骨架：绑定依赖 base URL 与读取超时，统一 GET/POST 入口。
 *
 * <p>本阶段没有任何真实调用方；stub 端口不触碰本类。真实实现接入时复用本类的
 * 超时与 base URL 口径，避免每个端口各自拼 URL。</p>
 */
public final class DependencyHttpClient {

    private final String baseUrl;
    private final long timeoutMs;
    private final HttpClient client;

    public DependencyHttpClient(String baseUrl, long timeoutMs) {
        if (timeoutMs <= 0) {
            throw new IllegalArgumentException("timeoutMs 必须为正: " + timeoutMs);
        }
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim();
        this.timeoutMs = timeoutMs;
        this.client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(timeoutMs))
                .build();
    }

    public String get(String path) {
        if (baseUrl.isEmpty()) {
            throw new IllegalStateException("依赖 base URL 未配置，stub 模式不应发起 HTTP 调用");
        }
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + normalize(path)))
                .timeout(Duration.ofMillis(timeoutMs))
                .GET()
                .build();
        try {
            return client.send(request, HttpResponse.BodyHandlers.ofString()).body();
        } catch (Exception e) {
            throw new IllegalStateException("依赖调用失败: " + baseUrl + normalize(path), e);
        }
    }

    public String baseUrl() {
        return baseUrl;
    }

    public long timeoutMs() {
        return timeoutMs;
    }

    private static String normalize(String path) {
        if (path == null || path.isBlank()) {
            return "";
        }
        return path.startsWith("/") ? path : "/" + path;
    }
}