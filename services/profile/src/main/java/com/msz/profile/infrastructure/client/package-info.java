/**
 * 出向 HTTP 客户端：{@code CredProfileClient} 调 CRED 的商户档案与信用分接口（任务 7.2）。
 *
 * <p>只实现 {@code application/port} 定义的端口；用 Spring {@code RestClient}（不引 WebClient /
 * reactor）。Base URL 与内部 Token 由 {@code config/ProfileCredClientConfiguration} 注入，
 * 真实值一律走环境变量（仓库内不落）。</p>
 */
package com.msz.profile.infrastructure.client;