/**
 * 出向端口：外部依赖能力的抽象（CRED 信用分读取、AICORE 图片审核提交）。
 *
 * <p>具体实现落 {@code infrastructure/client/}，由 {@code config/} 装配；{@code application/}
 * 只面向端口编程，不感知 {@code RestClient} / HTTP 头（07 号 §二 依赖方向）。</p>
 */
package com.msz.prod.application.port;