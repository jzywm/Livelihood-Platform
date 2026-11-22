/**
 * 持久化实体：与 {@code profile} / {@code profile_auth} / {@code profile_audit} 表一一对应，
 * 类名无后缀（07 号 G-11）。
 *
 * <p>字段名 = 列名 camelCase，逐列对齐 {@code er.md} §6.1~§6.3；JSON 列以 {@code String}
 * 承载 JSON 文本，枚举列以 {@code String} 承载字面量（枚举本体在 domain/model）。实体只有
 * 属性访问器、无业务方法（G-08）。</p>
 */
package com.msz.profile.pojo.entity;