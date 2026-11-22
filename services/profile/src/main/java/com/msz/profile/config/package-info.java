/**
 * 配置层：配置绑定（{@code @ConfigurationProperties}）与 Bean 装配。
 *
 * <p>依赖方向：{@code config/} → {@code controller/} + {@code infrastructure/} + {@code repository/}，
 * 是依赖图的唯一入口；任何业务包都不 import {@code config}（G-06 / G-12）。</p>
 */
package com.msz.profile.config;