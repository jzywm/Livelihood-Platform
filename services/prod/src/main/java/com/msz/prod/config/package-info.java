/**
 * 配置层：配置绑定（{@code @ConfigurationProperties}）与 Bean 装配。
 *
 * <p>依赖方向：{@code config/} → {@code controller/} + {@code infrastructure/} + {@code repository/}，
 * 是依赖图的唯一入口；任何业务包都不 import {@code config}（07 号 G-06 / G-12）。
 * 月表拦截器、幂等执行器、存证与出向客户端均在本包装配，业务类由后续任务补齐。</p>
 */
package com.msz.prod.config;