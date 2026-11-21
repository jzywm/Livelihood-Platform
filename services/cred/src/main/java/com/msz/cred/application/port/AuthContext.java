package com.msz.cred.application.port;

import com.msz.cred.domain.model.Role;

/**
 * 开发态鉴权上下文：由身份头解析后写入请求属性，供控制器/应用层读取。
 *
 * <p>只承载身份事实，不含业务判断；生产环境由网关剥离客户端伪造头后重新注入。</p>
 */
public record AuthContext(String accountId, Role role, boolean mfa, String jti) {
}