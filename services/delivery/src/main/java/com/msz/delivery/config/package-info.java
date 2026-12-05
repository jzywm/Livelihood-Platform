/**
 * 装配层：{@code @Configuration} / {@code @ConfigurationProperties}。
 *
 * <p>本包只做「把配置绑定成类型 + 把实现装配成 Bean」，不含业务分支（07 号 G-15）；
 * 配置键的唯一来源是 {@code application.yml} 与 {@code docs/联调口径/env.md} 的
 * E-52 / E-53 / E-54 / E-55，本包不新增键、不改键名。</p>
 */
package com.msz.delivery.config;