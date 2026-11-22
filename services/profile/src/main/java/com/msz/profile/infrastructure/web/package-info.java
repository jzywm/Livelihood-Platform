/**
 * Web 技术适配：请求级过滤器等与 Servlet 容器绑定的实现。
 *
 * <p>{@code InternalTokenFilter} 落本包（07 号 §五 第 5 条：Filter → infrastructure），
 * 只守卫 {@code /profile/internal/**}，缺失/不匹配 Token 一律 401 + 2001（fail-closed）。</p>
 */
package com.msz.profile.infrastructure.web;