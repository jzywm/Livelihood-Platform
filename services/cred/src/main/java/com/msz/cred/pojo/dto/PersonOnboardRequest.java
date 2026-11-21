package com.msz.cred.pojo.dto;

import java.util.List;

/**
 * 一人一档建档入参（openapi {@code PersonOnboardRequest}，CRED-10）。
 *
 * <p><b>字段逐条对齐契约</b>：{@code occupation}（必填，≤50）、{@code healthCertKeys}（健康证 OSS 对象键）、
 * {@code skillCertKeys}（技能证 OSS 对象键）。身份证号/姓名不在入参：R-02 口径下经实名回传获取，
 * 平台不收集证件照片。</p>
 *
 * <p>纯数据载体（无业务方法、无框架注解），校验与落库映射在 {@code application/person}。</p>
 */
public record PersonOnboardRequest(String occupation, List<String> healthCertKeys, List<String> skillCertKeys) {
}