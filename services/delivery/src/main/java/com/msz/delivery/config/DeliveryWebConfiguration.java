package com.msz.delivery.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.web.servlet.config.annotation.ContentNegotiationConfigurer;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 接入层内容协商口径（design D6 / 契约 {@code GET /delivery/orders/{orderId}/rider-location}）。
 *
 * <p><b>为什么忽略 {@code Accept}</b>：契约把该请求头标为「本期忽略：仅返回 JSON，SSE 开关后置」。
 * 若按默认协商，客户端只发 {@code Accept: text/event-stream} 会得到 {@code 406}，与「忽略」相反；
 * DELIVERY 本期只产出 {@code application/json}（统一 {@code Envelope}），因此关闭 Accept 协商、
 * 默认 JSON。将来实现 SSE 时删掉本类并在该端点上显式声明两种 media type。</p>
 *
 * <p>本类不放行业务逻辑，只声明「本服务只讲 JSON」；错误响应同样是 JSON，行为一致。</p>
 */
@Configuration
public class DeliveryWebConfiguration implements WebMvcConfigurer {

    @Override
    public void configureContentNegotiation(ContentNegotiationConfigurer configurer) {
        configurer.ignoreAcceptHeader(true)
                .defaultContentType(MediaType.APPLICATION_JSON);
    }
}