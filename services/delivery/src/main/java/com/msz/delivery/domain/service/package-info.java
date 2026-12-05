/**
 * 领域策略：纯函数式的业务规则计算（围栏距离判定、心跳去重窗口判定、轨迹链口径等）。
 *
 * <p>本包只允许 JDK 与 {@code com.msz.common} 的纯计算能力，不注入 Spring Bean、不触库、
 * 不读配置类（G-06）；配置值由应用层读出后作为方法参数传入。</p>
 */
package com.msz.delivery.domain.service;