/**
 * 出向端口：外部依赖能力的抽象（如 ACC 实名、CRED 信用分读取）。
 *
 * <p>具体实现落在 {@code infrastructure/}，application 只面向端口编程（07 号 §二 依赖方向）。</p>
 */
package com.msz.profile.application.port;