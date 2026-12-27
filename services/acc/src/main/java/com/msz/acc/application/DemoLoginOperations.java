package com.msz.acc.application;

/**
 * 演示登录的会话签发入口（PRD 34 R1，独立于 {@link SessionOperations}，避免扰动既有登录/换发/登出契约）。
 *
 * <p>实现必须复用与正常登录完全相同的账户校验、会话族建立与令牌签发（含后续吊销链路），
 * 仅跳过验证码；调用方负责演示开关、固定口令与号码白名单校验。</p>
 */
public interface DemoLoginOperations {

    /**
     * 以已通过演示口令校验的手机号签发会话（不消费验证码；账户不存在/注销/冻结/存储不可用口径与正常登录一致）。
     */
    SessionFlow.LoginOutcome demoLogin(String mobile);
}
